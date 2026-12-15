import { randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import type { SqliteConnectionProfile } from '../shared/contracts';
import { SqliteDriverError, type SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteExportTextFunction, type SqliteFileIdentity, type SqliteValue } from '../engine/sqlite/protocol';
import { readSqliteTableCatalogue, quoteSqliteIdentifier as q, type SqliteTableCatalogue, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { sqliteViewShapeKey, verifyStructureTriggers } from './sqliteObjects';
import { assertSqliteObjectPlanAcknowledgements, sqliteSynchronizedTriggerDefinition } from '../shared/sqliteObjects';
import { verifySqliteStructureIndexes } from './sqliteIndexes';
import { assertSqliteCreateFile, assertSqliteCreateNamesAvailable } from './sqliteTableCreate';
import { prepareSqliteStructureCopy, recheckSqliteStructureCopy, sqliteStructureCopyFacts, sqliteStructureCopyGuard,
  SqliteStructureCopyVerificationError, verifySqliteStructureCreatedObjects,
  type SqliteStructureCopyRequest, type SqliteStructureCopySnapshot } from './sqliteStructureCopy';
import { readSqliteTransferParent, verifySqliteCopyParents } from './sqliteTableCopyParents';
import { sqliteColumnsConfirmation, sqliteStructureCopyNames } from '../shared/sqliteColumns';
import { expectedSqliteColumnRenameForeignKeys } from './sqliteColumnRenameFacts';
import { sqliteTableHasAutoincrement } from './sqliteSchemaExport';
import { buildSqliteTableCreateDefault } from '../shared/sqliteTableCreate';
import { compileSqliteTableRebuildDefinition, compileSqliteTableRebuildCheckedCopyDefinition, inspectSqliteTableColumnCollations, normalizeSqliteTableRebuildDefinitionName } from '../shared/sqliteTableRebuildPlan';
import type { SqliteTablePrimaryKeyEdit } from '../shared/sqliteTablePrimaryKey';
import type { SqliteTableUniqueEdit } from '../shared/sqliteTableUnique';
import type { SqliteTableCheckEdit } from '../shared/sqliteTableChecks';
import type { SqliteTableForeignKeyEdit } from '../shared/sqliteTableForeignKeys';
import { buildSqliteTableRebuildGroupPlan, type buildSqliteTableRebuildPlan, type SqliteTableRebuildNames } from '../shared/sqliteTableRebuildExecutionPlan';
import { sqliteRebuildStoredKeyEquivalent, type SqliteRebuildComparisonInput } from '../engine/sqlite/rebuildComparison';
import { sqliteTableRebuildAdditionHidden, sqliteTableRebuildInspectionSchema, sqliteTableRebuildPreviewOutputSchema, sqliteTableRebuildLimits as limits, sqliteTableRebuildMessages as text, type SqliteTableRebuildAddition, type SqliteTableRebuildInspectInput, type SqliteTableRebuildInspectOutput, type SqliteTableRebuildPreviewInput, type SqliteTableRebuildPreviewOutput, type SqliteTableRebuildApplyInput, type SqliteTableRebuildReleaseInput, type SqliteTableRebuildChange, type SqliteTableRebuildEdits, type SqliteTableRebuildFact, type SqliteTableRebuildOutcome } from '../shared/sqliteTableRebuild';

export interface SqliteTableRebuildInspectRequest extends SqliteTableRebuildInspectInput { assertCurrent(): void; }
export interface SqliteTableRebuildPreviewRequest extends SqliteTableRebuildPreviewInput { rebuildNames: SqliteTableRebuildNames; additionalNames?: SqliteTableRebuildNames[]; assertCurrent(): void; }
export interface SqliteTableRebuildApplyRequest extends SqliteTableRebuildApplyInput { operationId: string; recordRebuildFact(fact: SqliteTableRebuildFact): void; assertCurrent(): void; }
export interface SqliteTableRebuildControl extends SqliteTableBrowseControl { beginCommit(): void; }
type Column = SqliteTableRebuildInspectOutput['columns'][number];
interface Index { name: string; origin: string; unique: string; partial: string; columns: SqliteValue[][]; }
interface ForeignViolation { child: string; parent: string; foreignKey: string; key: { kind: 'rowid'; value: string } | { kind: 'primary-key'; columns: string[]; values: SqliteValue[] }; }
interface ForeignCheck { unavailable: boolean; rows: string[]; identities: ForeignViolation[]; }
interface RebuildFacts {
  schemaVersion: string; catalogue: SqliteTableCatalogue; columns: Column[];
  objects: SqliteTableRebuildInspectOutput['relatedObjects']; roots: { type: string; name: string; table: string; root: string }[];
  strict: boolean; withoutRowid: boolean; autoIncrement: boolean; indexes: Index[]; foreignKeys: SqliteValue[][];
  sequences: SqliteValue[][]; foreign: ForeignCheck; validViews: string[];
  rowIdentity: SqliteTableRebuildInspectOutput['rowIdentity'];
}
export interface SqliteTableRebuildSnapshot {
  target: SqliteTableRebuildInspectOutput['target']; profile: SqliteConnectionProfile; identity: SqliteFileIdentity;
  version: string; facts: RebuildFacts; rowCount: string;
}
const stale = text.stale, equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const fold = (value: string) => value.replace(/[A-Z]/g, value => value.toLowerCase());
function integer(value: SqliteValue | undefined): string { if (!value || typeof value !== 'object' || value.type !== 'integer' || !/^(?:0|[1-9][0-9]{0,18})$/.test(value.value) || BigInt(value.value) > 9223372036854775807n) throw Error('SQLite重建非负整数事实无效'); return value.value; }
/** sqlite_sequence的rowid和seq均允许真实负INTEGER，严格保原64位值而不接受REAL或Number近似。 */
function signedInteger(value: SqliteValue | undefined): string { if (!value || typeof value !== 'object' || value.type !== 'integer' || !/^(?:0|-?[1-9][0-9]{0,18})$/.test(value.value)) throw Error('SQLite重建序列有符号整数事实无效'); const parsed = BigInt(value.value); if (parsed < -9223372036854775808n || parsed > 9223372036854775807n) throw Error('SQLite重建序列超过有符号64位范围'); return value.value; }
/** schema cookie按SQLite真实signed32读回，合法负cookie仍属于准确目录签名；不能误用计数非负门。 */
function schemaCookie(value: SqliteValue | undefined): string { if (!value || typeof value !== 'object' || value.type !== 'integer' || !/^(?:0|-?[1-9][0-9]{0,9})$/.test(value.value)) throw Error('SQLite重建schema cookie整数事实无效'); const parsed = BigInt(value.value); if (parsed < -2147483648n || parsed > 2147483647n) throw Error('SQLite重建schema cookie超过有符号32位范围'); return value.value; }
function exact(column: string): string { return `CASE WHEN typeof(${column})='text' THEN ${sqliteExportTextFunction}(${column},CAST(${column} AS BLOB)) ELSE ${column} END`; }

/** 目录、检查及COUNT全部完整读取，超预算绝不伪称没有依赖或违规。 */
async function read(driver: SqliteDriverSession, sql: string, parameters: SqliteValue[], maximum: number, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<SqliteValue[][]> {
  control.check(); const rows: SqliteValue[][] = [];
  const result = await driver.execute(sql, { parameters, maxRows: maximum, maxBytes: 16 * 1024 * 1024, onBatch: batch => { control.check(); rows.push(...batch.rows); } });
  control.check(); if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== rows.length) throw Error('SQLite重建元数据超过完整读取预算'); return rows;
}
/** 物理文件身份独立于schemaVersion，合法数据更新不能被误当作文件替换。 */
async function assertFile(snapshot: Pick<SqliteTableRebuildSnapshot, 'profile' | 'identity'>, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<void> {
  control.check(); try {
    const path = await realpath(snapshot.profile.sqlite.filePath!); control.check(); const value = await stat(snapshot.profile.sqlite.filePath!, { bigint: true }); control.check();
    if (path !== snapshot.identity.path || !value.isFile() || String(value.dev) !== snapshot.identity.device || String(value.ino) !== snapshot.identity.inode) throw Error(stale);
  } catch { control.check(); throw Error('SQLite重建原文件身份变化或无法确认，拒绝提交'); }
}
/** 公开只读检查与私有writer的固定保护模式相反，不能继承普通ALTER的FKON假定。 */
async function assertFlags(driver: SqliteDriverSession, control: SqliteTableBrowseControl): Promise<void> {
  const rebuild = driver.isRebuildWriter;
  if (integer((await read(driver, 'PRAGMA main.foreign_keys', [], 1, control))[0]?.[0]) !== (rebuild ? '0' : '1') || integer((await read(driver, 'PRAGMA main.legacy_alter_table', [], 1, control))[0]?.[0]) !== (rebuild ? '1' : '0') || integer((await read(driver, 'PRAGMA main.ignore_check_constraints', [], 1, control))[0]?.[0]) !== '0') throw Error('SQLite重建连接保护模式不符合原独立连接');
}
/** 坏FK只记录为不可检查，最终不能凭PRAGMA失败冒称没有新增违规。 */
async function foreignCheck(driver: SqliteDriverSession, control: SqliteTableBrowseControl): Promise<ForeignCheck> {
  let rows: SqliteValue[][];
  try {
    rows = await read(driver, 'PRAGMA main.foreign_key_check', [], 10001, control);
  } catch (reason) {
    control.check(); if (reason instanceof SqliteDriverError && reason.code === 'SQLITE_NATIVE_1' && reason.completedStatements === 0 && driver.isUsable && driver.transaction === true) return { unavailable: true, rows: [], identities: [] }; throw reason;
  }
  if (rows.length > 10000 || rows.some(row => row.length !== 4)) throw Error('SQLite重建完整外键检查超过预算或格式无效');
  // 只有原生PRAGMA本身失败可标unavailable；后续身份解释失败必须直接拒绝，不能降级丢失实际违规。
  const identities = await foreignIdentities(driver, rows, control); return { unavailable: false, rows: rows.map(row => JSON.stringify(row)).sort(), identities };
}
/** WR子表的PRAGMA rowid为NULL；完整真实PK才是违规行身份，tuple或条数都无法防止换行。 */
async function foreignIdentities(driver: SqliteDriverSession, rows: SqliteValue[][], control: SqliteTableBrowseControl): Promise<ForeignViolation[]> {
  const identities: ForeignViolation[] = [], groups = new Map<string, { child: string; parent: string; foreignKey: string; count: number }>(); let bytes = Buffer.byteLength(JSON.stringify(rows));
  const append = (identity: ForeignViolation) => { bytes += Buffer.byteLength(JSON.stringify(identity)); if (identities.length >= 10000 || bytes > limits.ddlBytes) throw Error('SQLite完整外键违规行身份超过10000项或2MiB预算'); identities.push(identity); };
  if (bytes > limits.ddlBytes) throw Error('SQLite完整外键原生违规超过2MiB预算');
  for (const row of rows) {
    control.check(); if (typeof row[0] !== 'string' || typeof row[2] !== 'string') throw Error('SQLite外键违规对象身份无效'); const child = row[0], parent = row[2], foreignKey = integer(row[3]);
    if (row[1] !== null) append({ child, parent, foreignKey, key: { kind: 'rowid', value: signedInteger(row[1]) } });
    else { const key = JSON.stringify([child, parent, foreignKey]), group = groups.get(key); if (group) group.count++; else groups.set(key, { child, parent, foreignKey, count: 1 }); }
  }
  for (const group of groups.values()) {
    control.check(); const flags = await read(driver, "SELECT type,wr FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY LIMIT 2", [group.child], 2, control);
    if (flags.length !== 1 || flags[0][0] !== 'table' || integer(flags[0][1]) !== '1') throw Error('SQLite外键NULL rowid不能确认为真实WITHOUT ROWID子表');
    const childColumns = await readColumns(driver, group.child, control), primary = childColumns.filter(column => column.primaryKey > 0).sort((a, b) => a.primaryKey - b.primaryKey);
    if (!primary.length || primary.length > limits.columns || primary.some((column, index) => column.primaryKey !== index + 1 || !column.notNull)) throw Error('SQLite外键违规子表缺少准确完整主键');
    const foreign = await read(driver, 'SELECT seq,"table","from","to" FROM pragma_foreign_key_list(?,\'main\') WHERE id=? ORDER BY seq LIMIT 1025', [group.child, { type: 'integer', value: group.foreignKey }], 1025, control);
    if (!foreign.length || foreign.length > limits.columns || foreign.some((row, index) => integer(row[0]) !== String(index) || typeof row[1] !== 'string' || fold(row[1]) !== fold(group.parent) || typeof row[2] !== 'string' || row[3] !== null && typeof row[3] !== 'string')) throw Error('SQLite外键违规无法对应完整原生字段映射');
    const parentColumns = await readColumns(driver, group.parent, control), parentPrimary = parentColumns.filter(column => column.primaryKey > 0).sort((a, b) => a.primaryKey - b.primaryKey), implicit = foreign.every(row => row[3] === null);
    if (implicit && (parentPrimary.length !== foreign.length || parentPrimary.some((column, index) => column.primaryKey !== index + 1)) || !implicit && foreign.some(row => row[3] === null)) throw Error('SQLite外键隐式父主键不能准确映射');
    const childNames = foreign.map(row => childColumns.find(column => fold(column.name) === fold(row[2] as string))?.name), parentNames = foreign.map((row, index) => implicit ? parentPrimary[index].name : parentColumns.find(column => fold(column.name) === fold(row[3] as string))?.name);
    if (childNames.some(name => name === undefined) || parentNames.some(name => name === undefined)) throw Error('SQLite外键引用的准确父子列不存在');
    const child = '"__dbark_fk_child"', parent = '"__dbark_fk_parent"', childField = (name: string) => child + '.' + q(name), parentField = (name: string) => parent + '.' + q(name);
    // FK使用父列affinity/默认collation；unary +去掉子列affinity，不能按子列声明类型或显式BINARY近似。
    const predicates = childNames.map(name => childField(name!) + ' IS NOT NULL').join(' AND '), matches = parentNames.map((name, index) => parentField(name!) + ' = +' + childField(childNames[index]!)).join(' AND ');
    const query = 'SELECT ' + primary.map(column => exact(childField(column.name))).join(',') + ' FROM main.' + q(group.child) + ' AS ' + child + ' WHERE ' + predicates + ' AND NOT EXISTS(SELECT 1 FROM main.' + q(group.parent) + ' AS ' + parent + ' WHERE ' + matches + ') ORDER BY ' + primary.map(column => childField(column.name) + ' COLLATE BINARY ASC').join(',') + ' LIMIT 10001';
    const values = await read(driver, query, [], 10001, control); if (values.length !== group.count) throw Error('SQLite外键真实违规主键与原PRAGMA multiplicity不一致，无法证明行身份');
    for (const value of values) { control.check(); if (value.length !== primary.length || value.some(cell => cell === null)) throw Error('SQLite外键真实违规主键为空或不完整'); append({ child: group.child, parent: group.parent, foreignKey: group.foreignKey, key: { kind: 'primary-key', columns: primary.map(column => column.name), values: value } }); }
  }
  if (identities.length !== rows.length) throw Error('SQLite外键违规行身份未覆盖完整原生结果'); return identities;
}
/** 原有效view只能保持有效；不读取业务行，不把既有坏view误判为本次造成。 */
async function validViews(driver: SqliteDriverSession, objects: RebuildFacts['objects'], control: SqliteTableBrowseControl): Promise<string[]> {
  const valid: string[] = [];
  for (const view of objects.filter(object => object.type === 'view')) {
    try { await read(driver, 'SELECT * FROM main.' + q(view.name) + ' LIMIT 0', [], 1, control); valid.push(view.name); }
    catch (reason) { control.check(); if (!(reason instanceof SqliteDriverError && reason.code === 'SQLITE_NATIVE_1' && reason.completedStatements === 0 && driver.isUsable && driver.transaction === true)) throw reason; }
  }
  return valid;
}
/** 仅真实可访问的rowid别名或原WITHOUT ROWID完整PK能定义复制顺序。 */
function rowIdentity(columns: Column[], indexes: Index[], withoutRowid: boolean): RebuildFacts['rowIdentity'] {
  const primary = columns.filter(column => column.primaryKey > 0).sort((a, b) => a.primaryKey - b.primaryKey);
  if (withoutRowid) {
    if (!primary.length || primary.some((column, index) => column.primaryKey !== index + 1)) throw Error('SQLite重建缺少完整WITHOUT ROWID主键');
    return { kind: 'primary-key', columns: primary.map(column => column.name) };
  }
  if (primary.length === 1 && primary[0].declaredType.toUpperCase() === 'INTEGER' && !indexes.some(index => index.origin === 'pk')) return { kind: 'rowid', source: primary[0].name };
  const available = ['_rowid_', 'rowid', 'oid'].find(name => !columns.some(column => fold(column.name) === name)); if (available) return { kind: 'rowid', source: available };
  throw Error('SQLite重建无法访问真实rowid；不会用普通唯一键冒充物理行身份');
}
/** 完整保留外键的所属表、编号及各字段映射，供重建前后核验。 */
async function readForeignDefinitions(driver: SqliteDriverSession, control: SqliteTableBrowseControl): Promise<SqliteValue[][]> {
  const rows = await read(driver, 'SELECT m.name,f.id,f.seq,f."table",f."from",f."to",f.on_update,f.on_delete,f."match" FROM main.sqlite_schema AS m JOIN pragma_foreign_key_list(m.name,\'main\') AS f WHERE m.type=\'table\' ORDER BY m.name COLLATE BINARY,f.id,f.seq LIMIT 10001', [], 10001, control);
  if (rows.length > 10000) throw Error('SQLite完整重建外键定义超过10000项预算');
  return rows;
}
/** 全main定义、root、外键和目标索引取自原生。联合变更的中间目录可跳过行级外键检查。 */
async function readFacts(driver: SqliteDriverSession, table: string, control: SqliteTableBrowseControl, deferForeignRows = false): Promise<RebuildFacts> {
  if (/^sqlite_/i.test(table)) throw Error('SQLite系统表不能重建'); await assertFlags(driver, control);
  const schemaVersion = schemaCookie((await read(driver, 'PRAGMA main.schema_version', [], 1, control))[0]?.[0]), catalogue = await readSqliteTableCatalogue(driver, table, control);
  const flags = await read(driver, "SELECT type,wr,strict FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY LIMIT 2", [table], 2, control);
  if (catalogue.kind !== 'table' || flags.length !== 1 || flags[0][0] !== 'table') throw Error('SQLite重建只支持main普通表，系统、虚拟、影子表和view拒绝写入');
  const rows = await read(driver, 'SELECT ' + ['type', 'name', 'tbl_name', 'sql'].map(exact).join(',') + ',rootpage FROM main.sqlite_schema WHERE type IN (\'table\',\'index\',\'view\',\'trigger\') ORDER BY type,name COLLATE BINARY LIMIT ' + (limits.relatedObjects + 1), [], limits.relatedObjects + 1, control);
  if (rows.length > limits.relatedObjects) throw Error('SQLite完整重建目录超过4096项预算');
  const objects = rows.map(row => ({ type: row[0] as 'table' | 'index' | 'view' | 'trigger', name: row[1] as string, table: row[2] as string, sql: row[3] as string | null })), roots = rows.map(row => ({ type: row[0] as string, name: row[1] as string, table: row[2] as string, root: integer(row[4]) }));
  if (objects.find(object => object.type === 'table' && object.name === table)?.sql !== catalogue.schemaSql) throw Error('SQLite重建原表定义无法无损确认');
  const columns: Column[] = catalogue.xinfo.map(row => ({ cid: Number(integer(row[0])), name: row[1] as string, declaredType: row[2] as string, notNull: integer(row[3]) === '1', defaultSql: row[4] as string | null, primaryKey: Number(integer(row[5])), hidden: Number(integer(row[6])) }));
  const foreignKeys = await readForeignDefinitions(driver, control);
  const sequences = objects.some(object => object.type === 'table' && object.name === 'sqlite_sequence') ? await read(driver, 'SELECT rowid,' + exact('name') + ',' + exact('seq') + ' FROM main.sqlite_sequence ORDER BY rowid LIMIT 10001', [], 10001, control) : []; if (sequences.length > 10000) throw Error('SQLite重建序列目录超过10000项预算');
  const indexes = await readIndexes(driver, table, control);
  const foreign = deferForeignRows ? { unavailable: true, rows: [], identities: [] } : await foreignCheck(driver, control);
  const withoutRowid = integer(flags[0][1]) === '1', facts: RebuildFacts = { schemaVersion, catalogue, columns, objects, roots, strict: integer(flags[0][2]) === '1', withoutRowid, autoIncrement: sqliteTableHasAutoincrement(catalogue.schemaSql, table), indexes, foreignKeys, sequences, foreign, validViews: await validViews(driver, objects, control), rowIdentity: rowIdentity(columns, indexes, withoutRowid) };
  if (Buffer.byteLength(JSON.stringify(facts)) > limits.ddlBytes) throw Error('SQLite完整重建元数据超过2MiB预算'); return facts;
}
/** 候选和最终目标都核完整index_xinfo，不仅凭CREATE成功推断自动索引正确。 */
async function readIndexes(driver: SqliteDriverSession, table: string, control: SqliteTableBrowseControl): Promise<Index[]> {
  const indexRows = await read(driver, 'SELECT name,origin,"unique",partial FROM pragma_index_list(?,\'main\') ORDER BY name COLLATE BINARY LIMIT 4097', [table], 4097, control); if (indexRows.length > 4096) throw Error('SQLite重建索引目录超过4096项预算'); const indexes: Index[] = [];
  for (const row of indexRows) { if (typeof row[0] !== 'string' || typeof row[1] !== 'string') throw Error('SQLite重建索引事实无效'); const columns = await read(driver, 'SELECT seqno,cid,name,"desc",coll,"key" FROM pragma_index_xinfo(?,\'main\') ORDER BY seqno LIMIT 1026', [row[0]], 1026, control); if (columns.length > 1025) throw Error('SQLite重建索引列目录超过完整预算'); indexes.push({ name: row[0], origin: row[1], unique: integer(row[2]), partial: integer(row[3]), columns }); } return indexes;
}
/** COUNT保持原生64位文本，不把业务行读入Main内存。 */
async function countRows(driver: SqliteDriverSession, table: string, control: SqliteTableBrowseControl): Promise<string> {
  const rows = await read(driver, 'SELECT COUNT(*) FROM main.' + q(table), [], 1, control), value = integer(rows[0]?.[0]); if (rows.length !== 1 || !/^(?:0|[1-9][0-9]*)$/.test(value) || BigInt(value) > 9223372036854775807n) throw Error('SQLite重建准确COUNT事实无效'); return value;
}
/** 目录比对排除合法数据/序列水位变化，但任何外部DDL/root变化都使旧能力失效。 */
function sameFacts(left: RebuildFacts, right: RebuildFacts): boolean { const schema = ({ foreign: _foreign, sequences: _sequences, ...facts }: RebuildFacts) => facts; return equal(schema(left), schema(right)); }
/** 所有独立RO事务必须由原连接显式回滚，退出证明仍归Runtime原资源账本。 */
async function snapshotRead<T>(driver: SqliteDriverSession, control: SqliteTableBrowseControl, action: () => Promise<T>): Promise<T> {
  let value!: T, failure: unknown, failed = false;
  try { control.check(); await driver.execute('BEGIN'); control.check(); value = await action(); } catch (reason) { failure = reason; failed = true; }
  control.beginCleanup();
  if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); } catch (reason) { control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason], 'SQLite重建检查及原读事务收尾均失败') : reason; failed = true; }
  else if (!driver.isClosed && driver.transaction !== false) { const reason = Error('SQLite重建原读事务状态未知'); control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason]) : reason; failed = true; }
  if (failed) throw failure; control.check(); return value;
}
/** inspect不创建候选、不试写DDL，完整目录与行身份来自独立只读快照。 */
export async function inspectSqliteTableRebuild(driver: SqliteDriverSession, profile: SqliteConnectionProfile, table: string, control: SqliteTableBrowseControl): Promise<SqliteTableRebuildSnapshot> {
  if (!driver.readOnly || driver.isRebuildWriter || !driver.identity) throw Error('SQLite重建检查必须独立只读且持有原文件身份');
  const snapshot: SqliteTableRebuildSnapshot = { target: { connectionId: profile.id, database: 'main', table }, profile: structuredClone(profile), identity: driver.identity, version: driver.version, rowCount: '0', facts: undefined! };
  await snapshotRead(driver, control, async () => { await assertFile(snapshot, control); snapshot.facts = await readFacts(driver, table, control); snapshot.rowCount = await countRows(driver, table, control); await assertFile(snapshot, control); }); return snapshot;
}
/** preview再次独立RO复核，不能让目录ABA或连接编辑沿用旧文件能力。 */
export async function verifySqliteTableRebuild(driver: SqliteDriverSession, input: SqliteTableRebuildSnapshot | SqliteTableRebuildSnapshot[],
  control: SqliteTableBrowseControl, indexes?: NonNullable<Group['indexPlan']>['selections'], creation?: SqliteStructureCopyRequest) {
  const snapshots = Array.isArray(input) ? input : [input];
  if (!driver.readOnly || driver.isRebuildWriter || snapshots.some(snapshot => !equal(driver.identity, snapshot.identity) || driver.version !== snapshot.version)) throw Error(stale);
  return snapshotRead(driver, control, async () => {
    for (const snapshot of snapshots) {
      await assertFile(snapshot, control);
      if (!sameFacts(snapshot.facts, await readFacts(driver, snapshot.target.table, control))) throw Error(stale);
      await assertFile(snapshot, control);
    }
    if (indexes) await verifySqliteStructureIndexes(driver, indexes, control);
    return creation && await prepareSqliteStructureCopy(driver, creation, snapshots[0].facts.objects, control, true);
  });
}

type Compiled = ReturnType<typeof buildSqliteTableRebuildPlan>;
export interface SqliteTableRebuildCatalogue extends SqliteTableRebuildSnapshot { id: string; expires: number; bytes: number; }
type Group = ReturnType<typeof buildSqliteTableRebuildGroupPlan>;
type RebuildSelection = SqliteTableRebuildEdits & { catalogue: SqliteTableRebuildCatalogue; names: SqliteTableRebuildNames };
interface RebuildPlan extends RebuildSelection { compiled?: Compiled; }
export interface SqliteTableRebuildClaim extends RebuildPlan {
  compiled: Compiled; additional?: RebuildPlan[]; indexPlan?: Group['indexPlan']; triggerPlan?: Group['triggerPlan'];
  columnDrops?: Group['columnDrops']; columnRenamesPlan?: Group['columnRenames'];
  copy?: SqliteStructureCopySnapshot; id: string; expires: number; bytes: number; confirmed: boolean;
}
export function compileSqliteTableRebuildGroup(selections: readonly RebuildSelection[], createdTables?: readonly string[]) {
  return buildSqliteTableRebuildGroupPlan(selections.map(({ catalogue, names, ...edits }) =>
    ({ source: publicSource(catalogue), names, edits })), createdTables);
}
function rebuildSql(group: Group, copy?: SqliteStructureCopySnapshot) {
  const sql = group.summary.sql, start = sql.length - (group.triggerPlan?.stored.length ?? 0);
  return copy ? [...sql.slice(0, start), ...copy.plan.compiled.sql, ...sql.slice(start)] : sql;
}
function selectedPlans(claim: SqliteTableRebuildClaim): RebuildPlan[] { return [claim, ...(claim.additional ?? [])]; }
/** sqlite_sequence的目标存在性与原rowid/水位精确保留，不把复制后的MAX(id)冒充原序列。 */
function targetSequence(facts: RebuildFacts, table: string): SqliteValue[] | undefined {
  const values = facts.sequences.filter(row => row[1] === table); if (values.length > 1) throw Error('SQLite重建目标有重复序列，无法准确恢复');
  if (values[0]) { if (values[0].length !== 3) throw Error('SQLite重建序列事实格式无效'); signedInteger(values[0][0]); signedInteger(values[0][2]); }
  return values[0];
}
/** 公共展示仅来自原快照；不把真实文件路径/私有SQL执行参数传到Renderer。 */
function publicSource(snapshot: SqliteTableRebuildSnapshot) {
  const sequence = targetSequence(snapshot.facts, snapshot.target.table);
  return { target: { ...snapshot.target }, columns: structuredClone(snapshot.facts.columns), tableSql: snapshot.facts.catalogue.schemaSql, relatedObjects: structuredClone(snapshot.facts.objects), strict: snapshot.facts.strict, withoutRowid: snapshot.facts.withoutRowid, rowIdentity: structuredClone(snapshot.facts.rowIdentity), ...(snapshot.facts.objects.some(object => object.type === 'table' && object.name === 'sqlite_sequence') ? { sequence: { present: !!sequence, ...(sequence ? { value: signedInteger(sequence[2]) } : {}) } } : {}) };
}
/** TTL阻止新领取，不能释放仍被原任务pin占用的字节；显式release同时撤销已过期pin。 */
export class SqliteTableRebuild {
  private readonly catalogues = new Map<string, SqliteTableRebuildCatalogue>(); private readonly previews = new Map<string, SqliteTableRebuildClaim>();
  private readonly pins = new Map<SqliteTableRebuildCatalogue, number>(); private readonly revoked = new WeakSet<SqliteTableRebuildCatalogue>(); private catalogueBytes = 0; private previewBytes = 0;
  private dropPreview(id: string): void { const value = this.previews.get(id); if (value) { this.previewBytes -= value.bytes; this.previews.delete(id); } }
  private dropCatalogue(id: string, revoke: boolean): void {
    const value = this.catalogues.get(id);
    if (revoke) { if (value) this.revoked.add(value); for (const pin of this.pins.keys()) if (pin.id === id) this.revoked.add(pin); for (const preview of this.previews.values()) if (selectedPlans(preview).some(plan => plan.catalogue.id === id)) this.dropPreview(preview.id); }
    if (value) { if (!this.pins.has(value)) this.catalogueBytes -= value.bytes; this.catalogues.delete(id); }
  }
  private prune(): void { for (const value of this.previews.values()) if (value.expires <= Date.now()) this.dropPreview(value.id); for (const value of this.catalogues.values()) if (value.expires <= Date.now()) this.dropCatalogue(value.id, false); }
  private count(): number { let count = this.catalogues.size; for (const pin of this.pins.keys()) if (this.catalogues.get(pin.id) !== pin) count++; return count; }
  publish(snapshot: SqliteTableRebuildSnapshot): SqliteTableRebuildInspectOutput {
    this.prune(); const bytes = Buffer.byteLength(JSON.stringify(snapshot)); if (this.count() >= limits.catalogues || this.catalogueBytes + bytes > limits.catalogueBytes) throw Error('SQLite重建目录能力预算已满');
    const value: SqliteTableRebuildCatalogue = { ...snapshot, id: randomUUID(), expires: Date.now() + limits.catalogueLifetimeMs, bytes }, output = sqliteTableRebuildInspectionSchema.parse({ ...publicSource(value), catalogueId: value.id, readOnly: value.profile.sqlite.readOnly, expiresAt: new Date(value.expires).toISOString() });
    this.catalogues.set(value.id, value); this.catalogueBytes += bytes; return output;
  }
  catalogue(id: string): SqliteTableRebuildCatalogue { this.prune(); const value = this.catalogues.get(id); if (!value) throw Error(stale); return value; }
  pin(value: SqliteTableRebuildCatalogue): { check(): void; release(): void } {
    this.prune(); if (this.revoked.has(value)) throw Error(stale);
    // 目录TTL先到而preview仍有效时，claim已归还preview预算；首次pin必须重新预留原目录的准确预算。
    if (!this.pins.has(value) && this.catalogues.get(value.id) !== value) { if (this.count() >= limits.catalogues || this.catalogueBytes + value.bytes > limits.catalogueBytes) throw Error('SQLite重建在途目录能力预算已满'); this.catalogueBytes += value.bytes; }
    this.pins.set(value, (this.pins.get(value) ?? 0) + 1); let released = false;
    return { check: () => { if (released || this.revoked.has(value)) throw Error(stale); }, release: () => { if (released) return; released = true; const count = this.pins.get(value)!; if (count > 1) this.pins.set(value, count - 1); else { this.pins.delete(value); if (this.catalogues.get(value.id) !== value) this.catalogueBytes -= value.bytes; } } };
  }
  /** 一组原目录共同占用能力预算，部分领取失败时释放已领取的目录。 */
  pinAll(catalogues: readonly SqliteTableRebuildCatalogue[]) {
    const pins: ReturnType<SqliteTableRebuild['pin']>[] = [];
    const release = () => pins.forEach(pin => pin.release());
    try { for (const catalogue of catalogues) pins.push(this.pin(catalogue)); }
    catch (reason) { release(); throw reason; }
    return { check: () => pins.forEach(pin => pin.check()), release };
  }
  /** 单表管理继续沿用原目录能力，和多表比较共用预览发布。 */
  preview(catalogue: SqliteTableRebuildCatalogue, changes: SqliteTableRebuildChange[], names: SqliteTableRebuildNames, columnOrder?: string[], foreignKeyEdits?: SqliteTableForeignKeyEdit[], primaryKeyEdit?: SqliteTablePrimaryKeyEdit, uniqueEdits?: SqliteTableUniqueEdit[], checkEdits?: SqliteTableCheckEdit[], additions?: SqliteTableRebuildAddition[]): SqliteTableRebuildPreviewOutput {
    return this.previewGroup([{ catalogue, names, changes, columnOrder, foreignKeyEdits, primaryKeyEdit, uniqueEdits, checkEdits, additions }]);
  }
  previewGroup(selections: readonly RebuildSelection[]): SqliteTableRebuildPreviewOutput {
    return this.publishGroup(selections, compileSqliteTableRebuildGroup(selections));
  }
  /** 只编译Main签发的固定名称。整组目录与索引检查完成后发布一次性预览。 */
  publishGroup(selections: readonly RebuildSelection[], group: Group, copy?: SqliteStructureCopySnapshot): SqliteTableRebuildPreviewOutput {
    const { compiled, summary, indexPlan, triggerPlan, columnDrops, columnRenames } = group;
    this.prune();
    const plans: RebuildPlan[] = selections.map(({ catalogue, ...edits }, index) => {
      if (this.revoked.has(catalogue)) throw Error(stale);
      return { catalogue, compiled: compiled[index], ...structuredClone(edits) };
    });
    const [first, ...additional] = plans, bytes = Buffer.byteLength(JSON.stringify({ plans, indexPlan, triggerPlan, columnDrops, columnRenames, copy }));
    if (this.previews.size >= limits.previews || this.previewBytes + bytes > limits.previewBytes) throw Error('SQLite重建预览能力预算已满');
    const value: SqliteTableRebuildClaim = { ...first, compiled: compiled[0], ...(additional.length ? { additional } : {}),
      ...(indexPlan ? { indexPlan } : {}), ...(triggerPlan ? { triggerPlan } : {}), ...(columnDrops.length ? { columnDrops } : {}), ...(copy ? { copy } : {}),
      ...(columnRenames.length ? { columnRenamesPlan: columnRenames } : {}),
      id: randomUUID(), expires: Date.now() + limits.previewLifetimeMs, bytes, confirmed: false };
    const output = sqliteTableRebuildPreviewOutputSchema.parse({ previewId: value.id, catalogueId: first.catalogue.id,
      target: { ...first.catalogue.target }, ...summary, ...sqliteStructureCopyFacts(copy), sql: rebuildSql(group, copy),
      expiresAt: new Date(value.expires).toISOString() });
    this.previews.set(value.id, value); this.previewBytes += bytes;
    return output;
  }
  /** 确认失败也消费整组准确预览，重建只领取一次。 */
  claim(input: SqliteTableRebuildApplyInput): SqliteTableRebuildClaim {
    this.prune(); const value = this.previews.get(input.previewId); if (!value) throw Error(stale);
    this.dropPreview(value.id);
    const tables = value.additional ? selectedPlans(value).map(plan => plan.catalogue.target.table) : undefined;
    let confirmed = input.confirmation === sqliteColumnsConfirmation(value.catalogue.target, tables,
      value.columnDrops ? true : undefined, value.copy && sqliteStructureCopyNames(value.copy.draft));
    try {
      if (value.triggerPlan) assertSqliteObjectPlanAcknowledgements(value.triggerPlan.requiredAcknowledgements, input.acknowledgements ?? []);
      else if (input.acknowledgements) confirmed = false;
    } catch { confirmed = false; }
    return { ...value, confirmed };
  }
  release(input: SqliteTableRebuildReleaseInput): void { if (input.previewId) this.dropPreview(input.previewId); if (input.catalogueId) this.dropCatalogue(input.catalogueId, true); }
  releaseConnection(id: string): void {
    for (const value of new Set([...this.catalogues.values(), ...this.pins.keys()])) if (value.target.connectionId === id) this.dropCatalogue(value.id, true);
    for (const value of this.previews.values()) if (value.catalogue.target.connectionId === id || value.copy?.profile.id === id) this.dropPreview(value.id);
  }
  settle(claim: SqliteTableRebuildClaim, outcome: SqliteTableRebuildOutcome['outcome']): void { if (outcome === 'committed' || outcome === 'unknown') for (const plan of selectedPlans(claim)) this.dropCatalogue(plan.catalogue.id, true); }
}

/** 候选可含唯一内部ordinal；移除后cid重新按用户列从0核对。 */
async function readColumns(driver: SqliteDriverSession, table: string, control: SqliteTableBrowseControl): Promise<Column[]> {
  const rows = await read(driver, 'SELECT cid,name,type,"notnull",dflt_value,pk,hidden FROM pragma_table_xinfo(?,\'main\') ORDER BY cid LIMIT 1026', [table], 1026, control); if (!rows.length || rows.length > 1025) throw Error('SQLite重建候选字段目录不完整');
  return rows.map(row => ({ cid: Number(integer(row[0])), name: row[1] as string, declaredType: row[2] as string, notNull: integer(row[3]) === '1', defaultSql: row[4] as string | null, primaryKey: Number(integer(row[5])), hidden: Number(integer(row[6])) }));
}
/** 仅明确PK计划可更新主键和隐含可空性；名称、生成标记及未计划列属性必须保持。 */
function expectedColumns(snapshot: SqliteTableRebuildSnapshot, changes: SqliteTableRebuildChange[], columnOrder?: string[], keyLayout?: Compiled['keyLayout'], additions?: Compiled['additions']): Column[] {
  const original = snapshot.facts.columns.map((column, cid) => { const change = changes.find(change => fold(change.column) === fold(column.name)); return { ...column, cid, ...(keyLayout?.columns.find(value => value.name === column.name) ?? {}), ...(change?.declaredType !== undefined ? { declaredType: change.declaredType } : {}), ...(change?.default !== undefined ? { defaultSql: buildSqliteTableCreateDefault(change.default) ?? null } : {}), ...(change?.generation ? { declaredType: change.generation.declaredType, notNull: !change.generation.nullable, defaultSql: null, hidden: change.generation.generation.storage === 'stored' ? 3 : 2 } : {}), ...(change?.ordinary ? { declaredType: change.ordinary.declaredType, notNull: !change.ordinary.nullable, defaultSql: buildSqliteTableCreateDefault(change.ordinary.default) ?? null, hidden: 0 } : {}) }; });
  for (const column of additions ?? []) {
    const defaultSql = 'default' in column ? buildSqliteTableCreateDefault(column.default) : undefined;
    const layout = keyLayout?.columns.find(value => value.name === column.name);
    // 原生目录去掉 DEFAULT 表达式最外层的括号，字符串字面量中的括号仍需保留。
    original.push({ cid: original.length, name: column.name, declaredType: column.declaredType, notNull: layout?.notNull ?? !column.nullable,
      defaultSql: defaultSql?.startsWith('(') ? defaultSql.slice(1, -1) : defaultSql ?? null, primaryKey: layout?.primaryKey ?? 0,
      hidden: sqliteTableRebuildAdditionHidden(column) });
  }
  if (!columnOrder) return original;
  const definitions = new Map(original.map(column => [column.name, column]));
  return columnOrder.map((name, cid) => ({ ...definitions.get(name)!, cid }));
}
function userColumns(columns: Column[], ordinal?: string): Column[] { return columns.filter(column => column.name !== ordinal).map((column, cid) => ({ ...column, cid })); }
/** 精确原生对象列表只允许计划目标及其附属索引/触发器发生重建。 */
async function verifyRetained(before: RebuildFacts, after: RebuildFacts, table: string, losslessColumns: string[], control: SqliteTableBrowseControl, changedOrder = false, expectedForeignKeys?: SqliteValue[][], keyPlan?: Compiled, deferForeignRows = false): Promise<void> {
  const owned = (object: { type: string; name: string; table: string }) => object.type === 'table' && object.name === table || ['index', 'trigger'].includes(object.type) && fold(object.table) === fold(table);
  const newSequence = !!keyPlan?.keyLayout?.autoIncrement && !before.objects.some(object => object.type === 'table' && object.name === 'sqlite_sequence');
  const original = before.objects.filter(object => !owned(object)), current = after.objects.filter(object => !owned(object) && !(newSequence && object.type === 'table' && object.name === 'sqlite_sequence' && object.sql === 'CREATE TABLE sqlite_sequence(name,seq)')); if (!equal(original, current)) throw Error('SQLite重建使非目标schema对象定义发生变化');
  for (const root of before.roots.filter(root => !owned(root))) if (!equal(root, after.roots.find(value => value.type === root.type && value.name === root.name))) throw Error('SQLite重建使非目标对象rootpage发生变化');
  for (const object of before.objects.filter(object => ['index', 'trigger'].includes(object.type) && fold(object.table) === fold(table) && object.sql !== null)) if (!equal(object, after.objects.find(value => value.type === object.type && value.name === object.name))) throw Error('SQLite原附属索引或触发器未按准确原SQL恢复');
  const explicit = (facts: RebuildFacts) => facts.objects.filter(object => ['index', 'trigger'].includes(object.type) && fold(object.table) === fold(table) && object.sql !== null); if (!equal(explicit(before), explicit(after))) throw Error('SQLite重建出现非计划附属索引或触发器');
  // 只有完整计划和native候选都核过的新目标外键可变；其他表的外键仍来自准确原目录。
  const normalizeForeign = changedOrder || expectedForeignKeys !== undefined;
  const expected = expectedForeignKeys === undefined ? before.foreignKeys : [...before.foreignKeys.filter(row => typeof row[0] !== 'string' || fold(row[0]) !== fold(table)), ...expectedForeignKeys];
  const foreign = (rows: SqliteValue[][]) => normalizeForeign ? normalizedForeignDefinitions(rows, table) : rows;
  if (!equal(foreign(expected), foreign(after.foreignKeys))) throw new ForeignKeyVerificationError(text.foreignDefinition);
  const sequences = (rows: SqliteValue[][]) => keyPlan?.sequenceChanged ? rows.filter(row => row[1] !== table) : rows;
  if (!equal(sequences(before.sequences), sequences(after.sequences))) throw Error('SQLite重建非计划序列存在性/水位/rowid变化');
  if (!deferForeignRows) {
    // PK与UNIQUE共同改变可用父键；全部最终外键须可检查且零违规，不能借原有坏关系放行。
    if (keyPlan && (after.foreign.unavailable || after.foreign.rows.length)) throw new ForeignKeyVerificationError(text.foreignUnavailable);
    if (after.foreign.unavailable || before.foreign.unavailable && after.foreign.rows.length !== 0) throw new ForeignKeyVerificationError(text.foreignUnavailable);
    if (!keyPlan && !before.foreign.unavailable) await assertRetainedForeignRows(before, after.foreign, after.foreignKeys, new Map([[fold(table), losslessColumns]]), control);
  }
  if (before.validViews.some(name => !after.validViews.includes(name))) throw Error('SQLite重建使原有效视图失效');
}
const foreignDefinitionKey = (table: string, id: string) => JSON.stringify([fold(table), id]);

/** 约束被移除或调整顺序时，SQLite 可将旧编号分配给另一约束。保留完整定义及重复约束的多重性。 */
function foreignDefinitions(rows: SqliteValue[][]): Map<string, string> {
  const groups = new Map<string, SqliteValue[][]>();
  for (const [table, id, ...definition] of rows) {
    if (typeof table !== 'string') throw Error('SQLite外键定义缺少准确所属表');
    const key = foreignDefinitionKey(table, integer(id)), parts = groups.get(key) ?? [];
    parts.push([table, ...definition]);
    groups.set(key, parts);
  }
  return new Map([...groups].map(([key, definition]) => [key, JSON.stringify(definition)]));
}
function normalizedForeignDefinitions(rows: SqliteValue[][], table: string): string[] {
  const own = (row: SqliteValue[]) => typeof row[0] === 'string' && fold(row[0]) === fold(table);
  return [...rows.filter(row => !own(row)).map(row => JSON.stringify(row)), ...foreignDefinitions(rows.filter(own)).values()].sort();
}

/** 用两侧共享的定义编号比较违规行，避免既有孤儿记录因原生外键编号变化被误判。 */
async function assertRetainedForeignRows(before: RebuildFacts, after: ForeignCheck, finalDefinitions: SqliteValue[][],
  lossless: Map<string, string[]>, control: SqliteTableBrowseControl): Promise<void> {
  if (!after.identities.length) return;
  const keys = new Map<string, string>();
  const identify = (foreign: ForeignCheck, rows: SqliteValue[][]) => {
    const definitions = foreignDefinitions(rows);
    return foreign.identities.map(value => {
      const definition = definitions.get(foreignDefinitionKey(value.child, value.foreignKey));
      if (definition === undefined) throw new ForeignKeyVerificationError(text.foreignDefinition);
      const key = keys.get(definition) ?? String(keys.size);
      keys.set(definition, key);
      return { ...value, foreignKey: key };
    });
  };
  await assertForeignSubset(identify(before.foreign, before.foreignKeys), identify(after, finalDefinitions), lossless, control);
}
/** 列号按准确名称映射；WITHOUT ROWID 的主键索引还会包含普通列作为辅助存储。 */
function reorderedIndexes(indexes: Index[], before: Column[], after: Column[], dropped?: ReadonlySet<string>): Index[] {
  return indexes.map(index => {
    const columns = index.columns.flatMap(row => {
      const cid = signedInteger(row[1]);
      if (BigInt(cid) < 0n) return [row];
      const column = before.find(column => column.cid === Number(cid)), mapped = column && after.find(value => value.name === column.name);
      if (!mapped && column && dropped?.has(column.name) && index.origin === 'pk' && integer(row[5]) === '0') return [];
      if (!mapped) throw Error('SQLite索引列号无法按保留字段映射');
      return [row.map((value, position) => position === 1 ? { type: 'integer' as const, value: String(mapped.cid) } : value)];
    });
    return { ...index, columns: dropped ? columns.map((row, seq) => [{ type: 'integer', value: String(seq) }, ...row.slice(1)]) : columns };
  });
}

/** 原索引 SQL 另行逐字核对。原生键目录中，仅计划字段可由旧默认规则变成新默认规则。 */
function retainedIndexCollations(original: Index[], final: Index[], before: RebuildFacts, table: string,
  changes: readonly SqliteTableRebuildChange[]): Index[] {
  const desired = new Map(changes.flatMap(change => change.collation === undefined ? [] :
    [[fold(change.column), fold(change.collation)] as const]));
  if (!desired.size) return original;
  const previous = inspectSqliteTableColumnCollations({ table, tableSql: before.catalogue.schemaSql, columns: before.columns });
  const byName = new Map(final.map(index => [index.name, index]));
  return original.map(index => ({ ...index, columns: index.columns.map((row, sequence) => {
    const name = row[2], oldCollation = row[4], newCollation = byName.get(index.name)?.columns[sequence]?.[4];
    if (typeof name !== 'string' || typeof oldCollation !== 'string' || typeof newCollation !== 'string') return row;
    const column = fold(name);
    return previous.get(column) === fold(oldCollation) && desired.get(column) === fold(newCollation)
      ? row.map((value, position) => position === 4 ? newCollation : value)
      : row;
  }) }));
}
/** WR冗余UNIQUE可能先于PK被native合并；只允许由最终PK精确推导的辅助键方向变化。 */
function uniqueAdjustedIndexes(original: Index[], candidate: Index[]): Index[] {
  const before = original.filter(index => index.origin === 'pk'), planned = candidate.filter(index => index.origin === 'pk');
  if (before.length !== 1 || planned.length !== 1) throw Error('SQLite唯一约束重建缺少准确WR主键原生索引');
  const keys = (index: Index) => index.columns.filter(row => integer(row[5]) === '1');
  const originalKeys = keys(before[0]), targetKeys = keys(planned[0]);
  const withoutDirection = (rows: SqliteValue[][]) => rows.map(row => row.filter((_, index) => index !== 3));
  if (!equal(withoutDirection(originalKeys), withoutDirection(targetKeys))) throw Error('SQLite唯一约束重建改变非计划的WR主键字段、顺序或排序规则');
  return original.map(index => index.origin !== 'c' ? index : { ...index, columns: index.columns.map(row => {
    if (integer(row[5]) === '1') return row;
    const key = targetKeys.find(key => equal(key[1], row[1]) && equal(key[2], row[2]) && equal(key[4], row[4]));
    if (!key) throw Error('SQLite显式索引辅助键无法对应最终WR主键');
    return row.map((value, position) => position === 3 ? key[3] : value);
  }) });
}
/** 原具体违规行可减少；新违规身份不能借重复NULL-rowid tuple或同数换行隐藏。 */
async function assertForeignSubset(before: ForeignViolation[], after: ForeignViolation[], losslessColumns: ReadonlyMap<string, readonly string[]>, control: SqliteTableBrowseControl): Promise<void> {
  const grouped = new Map<string, ForeignViolation[]>(), key = (value: ForeignViolation) => JSON.stringify([value.child, value.parent, value.foreignKey, value.key.kind]); let compared = 0;
  for (const value of before) { const groupKey = key(value), values = grouped.get(groupKey); if (values) values.push(value); else grouped.set(groupKey, [value]); }
  for (const value of after) {
    control.check(); const candidates = grouped.get(key(value)); if (!candidates?.length) throw new ForeignKeyVerificationError(text.foreignRows); let matched = -1;
    for (let index = 0; index < candidates.length; index++) {
      const current = value.key, original = candidates[index].key;
      const same = current.kind === 'rowid' && original.kind === 'rowid' ? current.value === original.value : current.kind === 'primary-key' && original.kind === 'primary-key' && equal(current.columns, original.columns) && current.values.every((cell, ordinal) => sqliteRebuildStoredKeyEquivalent(original.values[ordinal], cell, losslessColumns.get(fold(value.child))?.includes(current.columns[ordinal]) ?? false));
      // 最坏有界匹配也定期交还Main事件循环，撤销/关闭不必等待整个违规目录比完。
      if (++compared % 256 === 0) { await new Promise<void>(resolve => setImmediate(resolve)); control.check(); }
      if (same) { matched = index; break; }
    }
    if (matched < 0) throw new ForeignKeyVerificationError(text.foreignRows); candidates.splice(matched, 1);
  }
}
/** 补建之前核对已有表最终索引，避免把新表附属索引计入旧对象。 */
async function verifyRebuildIndexes(driver: SqliteDriverSession, indexPlan: NonNullable<Group['indexPlan']>, original: RebuildFacts,
  keyTables: ReadonlySet<string>, control: SqliteTableBrowseControl) {
  const removed = new Set(indexPlan.removed);
  // 改主键或UNIQUE产生的自动索引已逐表通过候选核对，此处验证所选显式索引及其余原索引。
  const expected = original.objects.filter(object => object.type === 'index' && !removed.has(fold(object.name)) &&
    (object.sql !== null || !keyTables.has(fold(object.table))))
    .concat(indexPlan.stored.map(index => ({ type: 'index' as const, ...index })));
  const actual = await read(driver, "SELECT " + ['name', 'tbl_name', 'sql'].map(exact).join(',') +
    " FROM main.sqlite_schema WHERE type='index' ORDER BY name COLLATE BINARY LIMIT " + (limits.relatedObjects + 1), [], limits.relatedObjects + 1, control);
  if (!equal(expected.map(({ name, table, sql }) => JSON.stringify([name, table, sql])).sort(),
    actual.filter(([, table, sql]) => sql !== null || typeof table !== 'string' || !keyTables.has(fold(table))).map(row => JSON.stringify(row)).sort()))
    throw Error('SQLite重建后索引归属或定义与确认计划不一致');
}

/** 索引与新父表全部就位后，复核最终外键和原违规记录身份。 */
async function verifyRebuildForeignKeys(driver: SqliteDriverSession, original: RebuildFacts,
  plans: readonly RebuildPlan[], changedParentKeys: boolean, control: SqliteTableBrowseControl) {
  const after = await foreignCheck(driver, control);
  if (after.unavailable || after.rows.length && (changedParentKeys || original.foreign.unavailable)) throw new ForeignKeyVerificationError(text.foreignUnavailable);
  if (after.rows.length) await assertRetainedForeignRows(original, after, await readForeignDefinitions(driver, control),
    new Map(plans.map(plan => [fold(plan.catalogue.target.table), plan.compiled?.losslessColumns ?? []])), control);
}

/** 即使子表为空或引用列全为 NULL，也要核对新增外键的实际父键。 */
async function verifyRebuildForeignParents(driver: SqliteDriverSession, plans: readonly RebuildPlan[], control: SqliteTableBrowseControl) {
  const verified = new Set<string>();
  for (const plan of plans) for (const edit of plan.foreignKeyEdits ?? []) {
    if (edit.kind === 'remove') continue;
    const { referencedTable, referencedColumns, columns } = edit.definition;
    const references = referencedColumns.length ? referencedColumns : columns.map(() => null);
    const key = JSON.stringify([fold(referencedTable), references]);
    if (verified.has(key)) continue;
    try { await readSqliteTransferParent(driver, referencedTable, references, 'main', control); }
    catch {
      control.check();
      throw new ForeignKeyVerificationError(text.foreignUnavailable);
    }
    verified.add(key);
  }
}

/** 回读全库触发器归属和定义，再编译最终事件以检查跨表依赖。 */
async function verifyRebuildTriggers(driver: SqliteDriverSession, triggerPlan: NonNullable<Group['triggerPlan']>,
  original: RebuildFacts, control: SqliteTableBrowseControl, createdTables?: readonly string[]) {
  try {
    const changed = new Set(triggerPlan.triggers.map(trigger => fold(trigger.name)));
    const expected = original.objects.filter(object => object.type === 'trigger' && !changed.has(fold(object.name)));
    const rows = await read(driver, 'SELECT ' + ['name', 'tbl_name', 'sql'].map(exact).join(',') +
      " FROM main.sqlite_schema WHERE type='trigger' ORDER BY name COLLATE BINARY LIMIT " + (limits.relatedObjects + 1),
    [], limits.relatedObjects + 1, control);
    const actual = rows.map(([name, table, sql]) => {
      if (typeof name !== 'string' || typeof table !== 'string' || typeof sql !== 'string') throw Error('SQLite触发器目录无效');
      return { type: 'trigger' as const, name, table, sql };
    });
    const byName = new Map(actual.map(object => [object.name, object]));
    for (const { name, table, sql } of triggerPlan.stored) {
      const stored = byName.get(name);
      if (!stored || fold(stored.table) !== fold(table) ||
        sqliteSynchronizedTriggerDefinition(stored.sql, name, table) !== sqliteSynchronizedTriggerDefinition(sql, name, table))
        throw Error('SQLite触发器归属或定义与预览不一致');
      expected.push(stored);
    }
    const definitionKey = (objects: readonly RebuildFacts['objects'][number][]) =>
      objects.map(({ name, table, sql }) => JSON.stringify([name, table, sql])).sort();
    if (!equal(definitionKey(expected), definitionKey(actual.filter(object => !createdTables?.includes(object.table)))))
      throw Error('SQLite触发器目录出现非计划变更');
    await verifyStructureTriggers(driver, actual, control);
  } catch {
    control.check();
    throw new RebuildTriggerVerificationError('目标触发器无法按最终结构编译或核验，请检查事件字段及正文依赖。');
  }
}
/** 更名核完整正文；CHECK原名路线分别核私有表达式及保留原限定引用的最终表达式。 */
function sameDefinition(candidateSql: string, finalSql: string, claim: RebuildPlan & { compiled: Compiled }): boolean {
  const columns = expectedColumns(claim.catalogue, claim.changes, claim.compiled.columnOrder, claim.compiled.keyLayout, claim.compiled.additions).map(column => ({ name: column.name, hidden: column.hidden }));
  if (claim.compiled.checkCopy) {
    const normalized = (table: string, tableSql: string) => normalizeSqliteTableRebuildDefinitionName({ table, tableSql, columns }, claim.compiled.names.verificationCandidate);
    return normalized(claim.compiled.names.candidate, candidateSql) === normalized(claim.compiled.names.candidate, claim.compiled.checkCopy.privateSql) && normalized(claim.catalogue.target.table, finalSql) === normalized(claim.catalogue.target.table, claim.compiled.checkCopy.finalSql);
  }
  return normalizeSqliteTableRebuildDefinitionName({ table: claim.compiled.names.candidate, tableSql: candidateSql, columns }, claim.compiled.names.verificationCandidate) === normalizeSqliteTableRebuildDefinitionName({ table: claim.catalogue.target.table, tableSql: finalSql, columns }, claim.compiled.names.verificationCandidate);
}
/** 比较只返回计数；不把SQL、默认值、字段或业务行写入任务事实。 */
function comparison(source: string, candidate: string, ordinal: string, columns: string[], identity: RebuildFacts['rowIdentity'], candidateIdentity: RebuildFacts['rowIdentity'], losslessColumns: string[] = [], sourceOrdinal?: string, candidateOrder?: string[], regeneratedColumns?: string[]): SqliteRebuildComparisonInput {
  return { source, candidate, candidateOrdinal: ordinal, columns, sourceOrder: identity.kind === 'rowid' ? [identity.source] : [...identity.columns], ...(identity.kind === 'rowid' && candidateIdentity.kind === 'rowid' ? { rowid: { source: identity.source, candidate: candidateIdentity.source } } : {}), losslessColumns, ...(sourceOrdinal ? { sourceOrdinal } : {}), ...(candidateOrder ? { candidateOrder } : {}), ...(regeneratedColumns?.length ? { regeneratedColumns } : {}) };
}
function rebuildScope(claim: SqliteTableRebuildClaim) {
  const plans = selectedPlans(claim), created = sqliteStructureCopyFacts(claim.copy);
  const removedColumns = claim.columnDrops?.reduce((total, plan) => total + plan.columns.length, 0);
  return { target: { ...claim.catalogue.target },
    ...(claim.additional ? { tables: plans.map(plan => plan.catalogue.target.table) } : {}),
    ...(claim.triggerPlan ? { triggers: claim.triggerPlan.triggers } : {}),
    ...(removedColumns ? { removedColumns } : {}),
    ...created,
    requestedStatements: plans.reduce((total, plan) => total + (plan.compiled?.sql.length ?? 0),
      (claim.indexPlan?.dropSql.length ?? 0) + (claim.indexPlan?.createSql.length ?? 0) +
      (claim.triggerPlan?.dropSql.length ?? 0) + (claim.triggerPlan?.stored.length ?? 0) + (created.createdStatements ?? 0) + (removedColumns ?? 0) +
      (claim.columnRenamesPlan?.reduce((total, item) => total + item.sql.length, 0) ?? 0)) };
}
/** 写入未发送也返回准确原操作和固定计划数量。 */
export function sqliteTableRebuildNotSent(claim: SqliteTableRebuildClaim, input: SqliteTableRebuildApplyRequest): SqliteTableRebuildOutcome {
  const fact: SqliteTableRebuildFact = { operationId: input.operationId, ...rebuildScope(claim), phase: 'not-sent', completedStatements: 0, sourceRows: '0', copiedRows: '0', verifiedRows: '0', commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false }; let warning = false;
  try { const value: unknown = input.recordRebuildFact(fact); if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('SQLite重建事实必须同步持久化'); } catch { warning = true; }
  return { operationId: input.operationId, target: { ...fact.target }, outcome: 'not-sent', fact, definitionVerified: false, message: text.notSent, ...(warning ? { cleanupWarning: true } : {}) };
}

/** 原重建及CHECK原名复制均在固定私有writer事务内完成；双验证表补足移除ordinal后的逐值证明。 */
/** 只传递固定的检查类别；不将驱动错误中的业务值、SQL或路径带到结果和任务。 */
class ForeignKeyVerificationError extends Error {}
class RebuildTriggerVerificationError extends Error {}
class RebuildColumnDropError extends Error {}
class RebuildColumnRenameError extends Error {}

/** 复制的数据已逐值核对。原生改名只应改变字段和依赖引用，不能替换对象或留下失效外键。 */
async function applyRebuildColumnRenames(driver: SqliteDriverSession, renames: Group['columnRenames'], control: SqliteTableBrowseControl,
  execute: (sql: string) => Promise<void>) {
  const before = await readFacts(driver, renames[0].table, control);
  if (before.foreign.unavailable) throw new ForeignKeyVerificationError(text.foreignUnavailable);
  const expected = [];
  for (const { table, actions } of renames) {
    const names = new Map(actions.map(action => [fold(action.name), action.newName]));
    const renamed = <T extends SqliteValue>(name: T) => typeof name === 'string' ? names.get(fold(name)) ?? name : name;
    const columns = (await readColumns(driver, table, control)).map(column => ({ ...column, name: renamed(column.name) }));
    const indexes = (await readIndexes(driver, table, control)).map(index => ({ ...index,
      columns: index.columns.map(row => row.map((value, position) => position === 2 ? renamed(value) : value)) }));
    expected.push({ table, columns, indexes });
  }
  for (const { sql } of renames) for (const statement of sql) await execute(statement);
  const after = await readFacts(driver, renames[0].table, control);
  if (!equal(before.roots, after.roots) || !equal(before.sequences, after.sequences) ||
    before.validViews.some(name => !after.validViews.includes(name))) throw Error('SQLite改名后目录对象或原有效视图发生变化');
  if (!equal(expectedSqliteColumnRenameForeignKeys(before.foreignKeys, renames), after.foreignKeys) ||
    after.foreign.unavailable || !equal(before.foreign.rows, after.foreign.rows)) throw new ForeignKeyVerificationError(text.foreignDefinition);
  for (const { table, columns, indexes } of expected) {
    if (!equal(columns, await readColumns(driver, table, control)) || !equal(indexes, await readIndexes(driver, table, control)))
      throw Error('SQLite改名后字段或索引与计划不一致');
  }
  const originalTriggers = new Map(before.objects.filter(object => object.type === 'trigger').map(object => [object.name, object.sql]));
  await verifyStructureTriggers(driver, after.objects.filter(object => object.type === 'trigger' && originalTriggers.get(object.name) !== object.sql), control);
}

export async function applySqliteTableRebuild(driver: SqliteDriverSession, claim: SqliteTableRebuildClaim, input: SqliteTableRebuildApplyRequest, control: SqliteTableRebuildControl): Promise<SqliteTableRebuildOutcome> {
  const plans = selectedPlans(claim), scope = rebuildScope(claim), copy = claim.copy;
  const keyTables = new Set(plans.filter(plan => plan.primaryKeyEdit || plan.uniqueEdits).map(plan => fold(plan.catalogue.target.table)));
  const changedIndexTables = new Set([...keyTables, ...plans.filter(plan => plan.compiled?.changedCollations).map(plan => fold(plan.catalogue.target.table))]);
  let begun = false, sent = false, committed = false, rollback = false, verified = false, completedStatements = 0, warning = false;
  let sourceRows = '0', copiedRows = '0', verifiedRows = '0', diagnostic = '';
  const copyChanges = new Map<number, string>();
  const fact = (phase: SqliteTableRebuildFact['phase']): SqliteTableRebuildFact => ({ operationId: input.operationId, ...scope, phase, completedStatements, sourceRows, copiedRows, verifiedRows, commitMayHaveBeenSent: sent || phase === 'commit-pending', commitAcknowledged: committed, rollbackAcknowledged: rollback });
  const record = (phase: SqliteTableRebuildFact['phase']) => { const value: unknown = input.recordRebuildFact(fact(phase)); if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('SQLite重建事实必须同步持久化'); };
  const check = () => { input.assertCurrent(); control.check(); };
  const execute = async (sql: string, options?: Parameters<SqliteDriverSession['execute']>[1]) => {
    check();
    try {
      const result = await driver.execute(sql, options);
      if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== 0) throw Error('SQLite重建固定语句缺少真实完整回执');
      completedStatements++;
      return result.statements[0].changes;
    } catch (reason) {
      if (reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1 && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated) completedStatements++;
      throw reason;
    }
  };
  try {
    check();
    if (!claim.confirmed || driver.readOnly || !driver.isRebuildWriter || driver.transaction !== false) throw Error(stale);
    const group = compileSqliteTableRebuildGroup(plans, copy && sqliteStructureCopyNames(copy.draft)), { indexPlan, triggerPlan, columnDrops, columnRenames } = group;
    // 父键与子外键可以分步骤就位。中间仍核对完整定义，行级外键以全部变更后的目标为准。
    const deferForeignRows = Boolean(plans.length > 1 || indexPlan || copy || columnDrops.length);
    if (!equal(group.compiled, plans.map(plan => plan.compiled)) || !equal(indexPlan, claim.indexPlan) ||
      !equal(triggerPlan, claim.triggerPlan) || !equal(columnDrops, claim.columnDrops ?? []) ||
      !equal(columnRenames, claim.columnRenamesPlan ?? [])) throw Error(stale);
    for (const { catalogue } of plans) {
      if (catalogue.profile.sqlite.readOnly || !equal(driver.identity, catalogue.identity) || driver.version !== catalogue.version) throw Error(stale);
      await assertFile(catalogue, control);
    }
    record('not-sent');
    try { await driver.execute('BEGIN IMMEDIATE'); begun = true; } catch (reason) { if (reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults[0]?.transaction === true) begun = true; throw reason; }
    if (copy) await recheckSqliteStructureCopy(driver, copy, { ...control, check });
    // 所有原目录在第一条DDL前复核。后续表在同一写锁内读取前序修改后的全库依赖。
    const checked: { plan: RebuildPlan; before?: RebuildFacts; rows: string }[] = [];
    for (const plan of plans) {
      check(); await assertFile(plan.catalogue, control);
      const table = plan.catalogue.target.table, before = await readFacts(driver, table, control, checked.length > 0);
      if (!sameFacts(plan.catalogue.facts, before)) throw Error(stale);
      checked.push({ plan, ...(checked.length ? {} : { before }), rows: plan.compiled ? await countRows(driver, table, control) : '0' });
    }
    sourceRows = checked.reduce((total, entry) => total + BigInt(entry.rows), 0n).toString();
    const finalControl = { ...control, check }, original = checked[0].before!;
    const originalViews = columnDrops.length ? await sqliteViewShapeKey(driver, original.objects, finalControl) : undefined;
    record('writing');
    if (indexPlan) await verifySqliteStructureIndexes(driver, indexPlan.selections, { ...control, check });
    for (const sql of [...(triggerPlan?.dropSql ?? []), ...(indexPlan?.dropSql ?? [])]) {
      await execute(sql); record('writing');
    }
    for (const { plan, rows: tableRows, before: initial } of checked) {
      if (!plan.compiled) continue;
      const tablePlan = { ...plan, compiled: plan.compiled }, snapshot = tablePlan.catalogue;
      check();
      const before = !indexPlan && !triggerPlan && initial ? initial : await readFacts(driver, snapshot.target.table, control, deferForeignRows);
      const copiedBefore = BigInt(copiedRows), verifiedBefore = BigInt(verifiedRows);
      let candidateSql = '', candidateIndexes: Index[] = [], candidateForeignKeys: SqliteValue[][] | undefined;
      const compare = async (request: SqliteRebuildComparisonInput) => {
        check(); const result = await driver.rebuildCompare(request, { onProgress: check }); check();
        if (result.sourceRows !== tableRows || result.candidateRows !== tableRows || result.verifiedRows !== tableRows)
          throw Error('SQLite重建全量比较数量与写锁内COUNT不一致');
      };
      const names = tablePlan.compiled.names, regenerated = new Set(tablePlan.changes.filter(change => change.generation !== undefined).map(change => fold(change.column))), identity = tablePlan.compiled.candidateRowIdentity, expected = expectedColumns(snapshot, tablePlan.changes, tablePlan.compiled.columnOrder, tablePlan.compiled.keyLayout, tablePlan.compiled.additions), fields = expected.map(column => column.name);
      for (const step of tablePlan.compiled.steps) {
        check();
        if (step.role === 'verification-create') {
          const first = comparison(snapshot.target.table, names.candidate, names.ordinal, before.columns.map(column => column.name), before.rowIdentity, identity, tablePlan.compiled.losslessColumns, undefined, tablePlan.compiled.columnOrder, before.columns.filter(column => regenerated.has(fold(column.name))).map(column => column.name));
          if (tablePlan.compiled.additions) first.candidateAddedColumns = tablePlan.compiled.additions.map(column => {
            const hidden = sqliteTableRebuildAdditionHidden(column);
            const primaryKey = expected.find(field => field.name === column.name)!.primaryKey;
            if (hidden) return { name: column.name, hidden };
            return primaryKey ? { name: column.name, primaryKey } : column.name;
          });
          if (tablePlan.compiled.rowidChanged) { first.rowidTransition = first.rowid; delete first.rowid; }
          await compare(first); verifiedRows = (verifiedBefore + BigInt(tableRows)).toString(); record('writing');
        }
        if (step.role === 'ordinal-index-drop') await compare(comparison(names.candidate, names.verificationCandidate, names.verificationOrdinal, fields, identity, identity, [], names.ordinal));
        if (step.role === 'original-drop') {
          if (!equal(await readColumns(driver, names.candidate, control), expected)) throw Error('SQLite移除内部序号后完整用户字段定义不一致');
          await compare(comparison(names.candidate, names.verificationCandidate, names.verificationOrdinal, fields, identity, identity));
          const rows = await read(driver, 'SELECT ' + exact('sql') + ' FROM main.sqlite_schema WHERE type=\'table\' AND name=? COLLATE BINARY', [names.candidate], 1, control); if (rows.length !== 1 || typeof rows[0][0] !== 'string') throw Error('SQLite候选最终定义无法确认'); candidateSql = rows[0][0] as string;
          if (tablePlan.foreignKeyEdits || tablePlan.primaryKeyEdit || tablePlan.uniqueEdits || tablePlan.compiled.checkCopy || tablePlan.compiled.changedNotNull || tablePlan.compiled.changedGenerated || tablePlan.compiled.changedCollations || tablePlan.compiled.additions) {
            const compileInput = { table: snapshot.target.table, tableSql: before.catalogue.schemaSql, columns: before.columns.map(column => ({ name: column.name, hidden: column.hidden })), candidateName: names.candidate, changes: tablePlan.changes, additions: tablePlan.compiled.additions, columnOrder: tablePlan.columnOrder, foreignKeyEdits: tablePlan.foreignKeyEdits, primaryKeyEdit: tablePlan.primaryKeyEdit, uniqueEdits: tablePlan.uniqueEdits, checkEdits: tablePlan.checkEdits };
            const plannedSql = tablePlan.compiled.checkCopy ? compileSqliteTableRebuildCheckedCopyDefinition(compileInput, names.ordinal).privateSql : compileSqliteTableRebuildDefinition(compileInput).candidateSql;
            const normalized = (tableSql: string) => normalizeSqliteTableRebuildDefinitionName({ table: names.candidate, tableSql, columns: expected.map(column => ({ name: column.name, hidden: column.hidden })) }, names.verificationCandidate);
            if (normalized(candidateSql) !== normalized(plannedSql)) throw new ForeignKeyVerificationError(text.foreignDefinition);
            candidateForeignKeys = (await read(driver, 'SELECT ?,f.id,f.seq,f."table",f."from",f."to",f.on_update,f.on_delete,f."match" FROM pragma_foreign_key_list(?,\'main\') AS f ORDER BY f.id,f.seq LIMIT 10001', [snapshot.target.table, names.candidate], 10001, control));
            if (candidateForeignKeys.length > 10000) throw Error('SQLite目标外键完整目录超过预算');
          }
          candidateIndexes = await readIndexes(driver, names.candidate, control);
        }
        if (step.role === 'verification-drop') {
          await compare(comparison(snapshot.target.table, names.verificationCandidate, names.verificationOrdinal, fields, identity, identity));
          if (!equal(await readColumns(driver, snapshot.target.table, control), expected)) throw Error('SQLite最终目标完整用户字段定义不一致');
        }
        const sequence = targetSequence(before, snapshot.target.table), parameters: SqliteValue[] = step.role === 'sequence-delete' ? [snapshot.target.table] : step.role === 'sequence-insert' ? [sequence?.[0] ?? { type: 'integer', value: '0' }, snapshot.target.table, sequence?.[2] ?? { type: 'integer', value: '0' }, { type: 'integer', value: sequence ? '1' : '0' }] : [];
        const trigger = step.role === 'restore-trigger' ? before.objects.find(object => object.type === 'trigger' && object.sql === step.sql && fold(object.table) === fold(snapshot.target.table)) : undefined;
        await execute(step.sql, { parameters, ...(trigger ? { createGuard: { kind: 'trigger' as const, name: trigger.name, allowedRelations: [snapshot.target.table] } } : {}) });
        if (step.role === 'original-copy') { if (await countRows(driver, names.candidate, control) !== tableRows) throw Error('SQLite复制候选行数与原COUNT不一致'); copiedRows = (copiedBefore + BigInt(tableRows)).toString(); }
        if (step.role === 'final-create') {
          if (!tablePlan.compiled.checkCopy || !equal(await readColumns(driver, snapshot.target.table, control), expected)) throw Error('SQLite原名重建字段与预览不一致');
          const rows = await read(driver, 'SELECT ' + exact('sql') + ' FROM main.sqlite_schema WHERE type=\'table\' AND name=? COLLATE BINARY', [snapshot.target.table], 1, control);
          if (rows.length !== 1 || typeof rows[0][0] !== 'string' || !sameDefinition(candidateSql, rows[0][0], tablePlan)) throw Error('SQLite原名重建完整定义与已核计划不一致');
        }
        if (step.role === 'final-copy' && await countRows(driver, snapshot.target.table, control) !== tableRows) throw Error('SQLite原名重建最终复制行数与原COUNT不一致');
        if (step.role === 'candidate-create' || step.role === 'verification-create') { const ordinal = step.role === 'candidate-create' ? names.ordinal : names.verificationOrdinal, table = step.role === 'candidate-create' ? names.candidate : names.verificationCandidate; if (!equal(userColumns(await readColumns(driver, table, control), ordinal), expected)) throw Error('SQLite候选原生字段定义与准确类型/default补丁不一致'); }
        record('writing'); check();
      }
      const after = await readFacts(driver, snapshot.target.table, control, deferForeignRows); if (!equal(after.columns, expected) || before.strict !== after.strict || before.withoutRowid !== after.withoutRowid || (tablePlan.primaryKeyEdit ? tablePlan.compiled.keyLayout!.autoIncrement : before.autoIncrement) !== after.autoIncrement || !equal(after.rowIdentity, identity) || !sameDefinition(candidateSql, after.catalogue.schemaSql, tablePlan)) throw Error('SQLite最终表定义、字段或表选项与已验证候选不一致');
      let originalIndexes = tablePlan.compiled.changedOrder ? reorderedIndexes(before.indexes, before.columns, expected) : before.indexes;
      if (tablePlan.uniqueEdits && !tablePlan.primaryKeyEdit && before.withoutRowid) originalIndexes = uniqueAdjustedIndexes(originalIndexes, candidateIndexes);
      const automatic = (indexes: Index[]) => indexes.filter(index => index.origin !== 'c').map(({ name: _name, ...index }) => JSON.stringify(index)).sort();
      const explicit = (indexes: Index[]) => indexes.filter(index => index.origin === 'c').map(index => tablePlan.primaryKeyEdit ? { ...index, columns: index.columns.filter(row => integer(row[5]) === '1') } : index);
      const finalExplicit = explicit(after.indexes);
      const expectedExplicit = retainedIndexCollations(explicit(originalIndexes), finalExplicit, before, snapshot.target.table, tablePlan.changes);
      if (!equal(automatic(candidateIndexes), automatic(after.indexes)) || !equal(expectedExplicit, finalExplicit)) throw Error('SQLite原生自动索引或原explicit索引后验不一致');
      if (tablePlan.compiled.sequenceChanged) {
        const sequence = targetSequence(after, snapshot.target.table);
        if (tablePlan.compiled.keyLayout!.autoIncrement) {
          if (identity.kind !== 'rowid' || !sequence) throw Error('SQLite新自增主键缺少真实序列');
          const expectedSequence = await read(driver, 'SELECT MAX(0,COALESCE(MAX(' + q(identity.source) + '),0)) FROM main.' + q(snapshot.target.table), [], 1, control);
          if (expectedSequence.length !== 1 || !equal(sequence[2], expectedSequence[0][0])) throw Error('SQLite新自增主键水位与当前完整原生值不一致');
        } else if (sequence) throw Error('SQLite停用自增后目标序列未移除');
      }
      await verifyRetained(before, after, snapshot.target.table, tablePlan.compiled.losslessColumns, { ...control, check }, tablePlan.compiled.changedOrder, candidateForeignKeys, tablePlan.primaryKeyEdit || tablePlan.uniqueEdits ? tablePlan.compiled : undefined, deferForeignRows); if (await countRows(driver, snapshot.target.table, control) !== tableRows) throw Error('SQLite最终准确行数发生变化');
    }
    // 原生 ALTER 移除字段值，后验检查保留的字段、行数、索引、视图和依赖仍完整。
    for (const { table, columns, sql } of columnDrops) {
      const before = await readFacts(driver, table, finalControl, true), beforeRows = await countRows(driver, table, finalControl);
      const dropped = new Set(columns), expected = before.columns.filter(column => !dropped.has(column.name)).map((column, cid) => ({ ...column, cid }));
      try {
        for (const statement of sql) { await execute(statement); record('writing'); }
        const after = await readFacts(driver, table, finalControl, true);
        if (!equal(expected, after.columns) || !equal(reorderedIndexes(before.indexes, before.columns, expected, dropped), after.indexes) ||
          before.strict !== after.strict || before.withoutRowid !== after.withoutRowid || before.autoIncrement !== after.autoIncrement ||
          await countRows(driver, table, finalControl) !== beforeRows) throw Error('SQLite删除字段后原表目录或行数不一致');
        await verifyRetained(before, after, table, [], finalControl, false, undefined, undefined, true);
      } catch {
        check();
        throw new RebuildColumnDropError('删除字段无法保留目标表的原有依赖或数据，已撤销联合变更。');
      }
    }
    for (const sql of indexPlan?.createSql ?? []) { await execute(sql); record('writing'); }
    if (indexPlan) await verifyRebuildIndexes(driver, indexPlan, original, changedIndexTables, finalControl);
    if (copy) {
      const { compiled, tables } = copy.plan;
      const insertAt = new Set(tables.map(table => table.insertAt));
      await assertSqliteCreateNamesAvailable(driver, compiled, finalControl, copy.plan.views);
      for (const [index, sql] of compiled.sql.entries()) {
        const createGuard = sqliteStructureCopyGuard(copy, index);
        const changes = await execute(sql, { parameters: compiled.parameters[index] ?? [], ...(createGuard ? { createGuard } : {}) });
        if (insertAt.has(index)) copyChanges.set(index, changes);
        record('writing');
      }
      // 重建writer临时关闭FK动作。显式核对新表、已有表与自引用中每个实际父键。
      const pairs = tables.map(({ draft }) => ({ source: draft.source, target: draft.name }));
      await verifySqliteCopyParents(driver, pairs.map(pair => pair.source), [...pairs, ...(copy.draft.parentTables ?? [])], finalControl);
    }
    if (triggerPlan) {
      for (const trigger of triggerPlan.stored) {
        await execute(trigger.sql, { parameters: [], createGuard: { kind: 'trigger', name: trigger.name, allowedRelations: [trigger.table] } });
        record('writing');
      }
    }
    if (copy || columnDrops.length) {
      const final = await readFacts(driver, claim.catalogue.target.table, finalControl, true);
      let existingObjects = final.objects;
      if (copy) {
        existingObjects = await verifySqliteStructureCreatedObjects(driver, copy, final.objects, copyChanges, finalControl);
        await assertSqliteCreateFile(copy, finalControl);
      }
      if (originalViews && originalViews !== await sqliteViewShapeKey(driver, existingObjects, finalControl))
        throw new RebuildColumnDropError('删除字段会改变原视图的输出列，已撤销联合变更。');
      if (!triggerPlan) try { await verifyStructureTriggers(driver, final.objects, finalControl); }
      catch {
        check();
        throw new RebuildTriggerVerificationError('目标触发器无法按最终结构编译或核验，请检查事件字段及正文依赖。');
      }
    }
    if (triggerPlan) await verifyRebuildTriggers(driver, triggerPlan, original, finalControl, scope.createdTables);
    await verifyRebuildForeignParents(driver, plans, finalControl);
    if (deferForeignRows) await verifyRebuildForeignKeys(driver, original, plans, keyTables.size > 0, finalControl);
    if (columnRenames.length) try {
      await applyRebuildColumnRenames(driver, columnRenames, finalControl, async sql => { await execute(sql); record('writing'); });
    } catch {
      check();
      throw new RebuildColumnRenameError('字段改名未能核验目标定义及依赖，请检查视图、触发器和外键。');
    }
    verified = true; await assertFile(claim.catalogue, control); record('commit-pending'); check(); control.beginCommit(); sent = true; await driver.execute('COMMIT'); committed = true; try { record('committed'); } catch { warning = true; }
  } catch (reason) {
    if (reason instanceof RebuildTriggerVerificationError || reason instanceof RebuildColumnDropError || reason instanceof RebuildColumnRenameError ||
      reason instanceof SqliteStructureCopyVerificationError) diagnostic = reason.message;
    if (reason instanceof ForeignKeyVerificationError && (claim.indexPlan || claim.columnDrops || copy || changedIndexTables.size || plans.some(plan => plan.foreignKeyEdits))) diagnostic = reason.message;
    if (sent && reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1 && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated && reason.completedResults[0].transaction === false) { committed = true; warning = true; try { record('committed'); } catch { /* 真实COMMIT statementEnd不能因末回包丢失被抹去。 */ } }
  }
  if (!committed) {
    // BEGIN之后任何控制回调异常都不能逃到外层被当作not-sent；真实ROLLBACK仍独立尝试并只凭ACK标记。
    try { control.beginCleanup(); } catch { warning = true; }
    const cleanupFailed = (reason: unknown) => { try { control.cleanupFailed(reason); } catch { warning = true; } };
    if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); rollback = true; } catch (reason) { cleanupFailed(reason); } else if (begun) cleanupFailed(Error('SQLite重建原写事务回滚未确认'));
  }
  const outcome: SqliteTableRebuildOutcome['outcome'] = committed ? 'committed' : rollback ? 'rolled-back' : begun || sent ? 'unknown' : 'not-sent'; if (!committed) try { record(outcome); } catch { warning = true; }
  return { operationId: input.operationId, target: scope.target, outcome, fact: fact(outcome), definitionVerified: committed && verified, message: committed ? text.committed : outcome === 'unknown' ? text.unknown : outcome === 'rolled-back' ? text.rolledBack + (diagnostic ? ' ' + diagnostic : '') : text.notSent, ...(warning ? { cleanupWarning: true } : {}) };
}
