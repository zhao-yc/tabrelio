import { createHash, randomUUID } from 'node:crypto';
import { readColumnOnUpdate, sameColumnOnUpdate } from '../shared/tableColumnPatches';
import { structureTaskQuery as columnTaskQuery, readStructureDefinition as readDefinition, structureDocumentOf as documentOf, assertStructureDefinitionUnchanged as assertSnapshot, sameStructureFragment as sameFragment, type StructureTaskContext as ColumnTaskContext, type StructureColumnEncoding as ColumnEncoding, type StructureDefinitionRead as DefinitionRead } from './structureDefinition';
export { columnTaskQuery };
export type { ColumnTaskContext };
import type { ResultSetHeader } from 'mysql2';
import { StructurePatchCache, structureCacheLimits, type StructureCacheScope } from './structurePatchCache';
import { editableColumnType, tableDefinitionTokens } from './tableColumnDefinition';
import { buildTableColumnPatchSql, mysqlNullableDefaultUsesDefinition, type ColumnPatchSqlPlan } from './tableColumnPatchSql';
import { columnPatchAccess, hasUnprovenBinaryDefault, definitionOmittingSqlModes, readControlledTimestampDefault, tableColumnDefaultRisks, tableColumnDefaultRiskMessage, tableColumnPatchLimits, validateColumnPatches, type ColumnPatch, type TableColumnApplyInput, type TableColumnApplyOutput, type TableColumnApplyProgress, type TableColumnDefinitionDocument, type TableColumnGetInput, type TableColumnGetOutput, type TableColumnPatchTarget, type TableColumnPreviewInput, type TableColumnPreviewOutput, type TableColumnView, type TableDefinitionContext } from '../shared/tableColumnPatches';
import type { ColumnDefaultPatch, ColumnTypePatch, ReadColumnDefault, TableColumnDefinition } from '../shared/tableColumnPatches';
import { columnCollationAcknowledgements } from '../shared/tableColumnPatches';
import { readColumnCollationTaskFacts, assertColumnCollationTaskUnchanged, columnCollationTaskCatalog, columnCollationTaskViews, type ColumnCollationTaskFacts } from './tableColumnCollationTaskRead';
import { buildColumnCollationExecutionPlan, verifyColumnCollationExecution, type ColumnCollationExecutionPlan } from './tableColumnCollationExecution';
import { readGeneratedColumnDefinition, sameGeneratedColumnExpression, compileGeneratedColumnExpression } from './tableGeneratedColumn';
import { readGeneratedColumnFacts, assertGeneratedColumnUnchanged, verifyGeneratedColumnCatalog, verifyGeneratedExpressionCatalog, type GeneratedColumnRead } from './tableGeneratedColumnRead';
import { generatedExpressionAccess, prepareGeneratedExpressionAccess } from './tableGeneratedExpressionPlan';
import { readTableColumnAutoIncrementFacts, assertTableColumnAutoIncrementUnchanged, type TableColumnAutoIncrementFacts } from './tableColumnAutoIncrementRead';
import { tableColumnAutoIncrementAccess, planTableColumnAutoIncrement, verifyTableColumnAutoIncrement, sameTableColumnAutoIncrementMode,
  tableColumnAutoIncrementExecutionMode, type TableColumnAutoIncrementPlan } from './tableColumnAutoIncrementSql';
import { indexReferenceNames } from './tableIndexRead';
import { readColumnEncodingFacts, assertColumnEncodingUnchanged, type ColumnEncodingFacts } from './tableColumnEncodingRead';
import { buildColumnEncodingPlan, checkColumnEncodingRoundtrip, columnEncodingAccess, textColumnByteLimit,
  verifyColumnEncodingChange, type ColumnEncodingPlan } from './tableColumnEncodingSql';
import { columnEncodingMessages } from '../shared/tableColumnEncoding';
import { identifier, qualified } from './sql';
import { mysqlStorageTypes, sqliteNetworkWidening } from '../shared/sqliteNetworkColumnTypes';

export const columnTaskLimits = structureCacheLimits;
export interface ColumnTaskOptions { label: string; columnPatch: TableColumnApplyProgress; executionTarget?: { database: string; table: string }; }
export interface ColumnTaskHost { run<T>(connectionId: string, taskId: string, action: (context: ColumnTaskContext) => Promise<T>, options: ColumnTaskOptions): Promise<T>; }
interface Snapshot extends DefinitionRead { id: string; target: TableColumnPatchTarget; revision: number; expires: number; refs: Map<string, string>; bytes: number; collation?: ColumnCollationTaskFacts; generated?: GeneratedColumnRead; autoIncrement?: TableColumnAutoIncrementFacts; encoding?: ColumnEncodingFacts; }
interface PreviewBase { snapshot: Snapshot; patches: ColumnPatch[]; expires: number; bytes: number; }
interface LegacyPreview extends PreviewBase { kind: 'legacy'; plan: ColumnPatchSqlPlan; generated?: GeneratedColumnRead; verifyExistingValues?: true; }
interface CollationPreview extends PreviewBase { kind: 'collation'; plan: ColumnCollationExecutionPlan; collation: ColumnCollationTaskFacts; }
interface AutoIncrementPreview extends PreviewBase { kind: 'auto-increment'; plan: TableColumnAutoIncrementPlan; autoIncrement: TableColumnAutoIncrementFacts; }
interface EncodingPreview extends PreviewBase { kind: 'encoding'; plan: ColumnEncodingPlan; encoding: ColumnEncodingFacts; }
type Preview = LegacyPreview | CollationPreview | AutoIncrementPreview | EncodingPreview;

/** 编码投影只认独立私有事实；缺省不改变七属性或旧collation权限。 */
function encodingViews(columns: TableColumnView[], facts: ColumnEncodingFacts): TableColumnView[] {
  const pairs = new Map(facts.base.encodings.map(value => [value.name, value]));
  return columns.map(column => { const value = pairs.get(column.name); return value?.charset && value.collation ? { ...column, encoding: { current: { charset: value.charset, collation: value.collation }, access: columnEncodingAccess(facts, column.columnRef) } } : column; });
}

/** SHA 仅用于定义及身份相等校验，不持久化 SQL 或服务器凭据。 */
const hash = (source: string): string => createHash('sha256').update(source).digest('hex');
/** 私有计划含真实Map证据，计量和比较不能由JSON默认行为丢失条目。 */
const evidenceJson = (value: unknown): string => JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item);
/** 所有准备与终态共享一份证据，释放失败不能把已收到的 DDL OK 改成未提交。 */
const initialProgress = (): TableColumnApplyProgress => ({ phase: 'connecting', ddlSubmitted: false, ddlCompleted: false, definitionVerified: false, outcome: 'not-sent' });

/** 投影使用服务端快照引用及共享能力，不把名称对象当字典，也不泄露物理连接编号。 */
function views(document: TableColumnDefinitionDocument, refs: Map<string, string>, serverVersion: string, unreliable = new Set<string>(), encodings: ColumnEncoding[] = [], generated?: GeneratedColumnRead): TableColumnView[] {
  const byName = new Map([...refs].map(([ref, name]) => [name, ref]));
  const generationAccessFor = generated ? generationAccess(document, serverVersion) : undefined;
  return document.columns.map(column => { const generation = generationView(document, column.name, serverVersion, generated, generationAccessFor); return { columnRef: byName.get(column.name) ?? randomUUID(), name: column.name, ordinal: column.ordinal, typeSql: column.type.raw, editableType: editableColumnType(column, document.context, encodings.find(encoding => encoding.name === column.name)), nullable: column.nullable,
    // 只改变显示投影，不把损失字节的文本伪装成原值；内部可定位 DEFAULT 仍允许显式专用覆盖。
    default: hasUnprovenBinaryDefault(column) ? { kind: 'opaque' as const, sql: column.attributes.find(attribute => attribute.kind === 'default')!.raw, reason: '二进制默认值的原始字节不可证明，请显式选择新默认值或删除默认值' } : column.default,
    comment: column.comment, rawDefinition: column.raw, ...(generation ? { generation } : {}), ...(generated?.references.includes(column.name) ? { generatedReference: true } : {}), ...(readColumnOnUpdate(column) === undefined ? {} : { onUpdate: readColumnOnUpdate(column) }), access: { ...columnPatchAccess(column, document.context.dialect, serverVersion), ...(unreliable.has(column.name) ? { onUpdate: { editable: false, reason: '自动更新时间目录与原定义不一致，不能修改该属性' } } : {}) } }; });
}

/** 既有生成属性独立投影；真实目录不可用只禁用新专属操作，不扩原七项access。 */
function generationView(document: TableColumnDefinitionDocument, name: string, serverVersion: string, facts?: GeneratedColumnRead, accessFor?: ReturnType<typeof prepareGeneratedExpressionAccess>): TableColumnView['generation'] | undefined {
  const value = readGeneratedColumnDefinition(document, name), column = document.columnsByName.get(name), type = column && editableColumnType(column, document.context);
  if (!value || !type || !['integer', 'decimal'].includes(type.kind)) return;
  let access: NonNullable<TableColumnView['generation']>['access'] = { editable: false, reason: '生成列表达式目录或物理身份未完整核实，请重新读取' };
  if (facts) {
    try { access = accessFor ? accessFor(name) : generatedExpressionAccess(document, name, serverVersion); }
    catch { access = { editable: false, reason: '当前生成列表达式的专属可编辑资格不能证明' }; }
  }
  return { storage: value.storage, expression: value.sql, access };
}

/** 同一文档只建立一次词法依赖索引；无法证明只禁用专属属性，不能阻断普通编辑。 */
function generationAccess(document: TableColumnDefinitionDocument, serverVersion: string): ReturnType<typeof prepareGeneratedExpressionAccess> {
  try { return prepareGeneratedExpressionAccess(document, serverVersion); }
  catch { return () => ({ editable: false, reason: '现有生成表达式的本表依赖不能完整证明' }); }
}

/** 只在字段流程核对EXTRA；不修改共用结构读取器或把目录缺失当作无自动更新。 */
async function onUpdateCatalog(context: ColumnTaskContext, target: TableColumnPatchTarget, document: TableColumnDefinitionDocument): Promise<Set<string>> {
  const temporal = document.columns.filter(column => /^(?:DATETIME|TIMESTAMP)\b/i.test(column.type.raw));
  const bad = new Set<string>(); if (!temporal.length) return bad;
  const literal = (value: string) => `CONVERT(X'${Buffer.from(value, 'utf8').toString('hex')}' USING utf8mb4)`;
  const rows = (await columnTaskQuery<{ name: string; extra: string }[]>(context, `SELECT COLUMN_NAME AS name, EXTRA AS extra FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ${literal(target.database)} AND TABLE_NAME = ${literal(target.table)} ORDER BY ORDINAL_POSITION LIMIT 4097`)).rows;
  if (rows.length !== document.columns.length || rows.some((row, index) => row.name !== document.columns[index].name)) return new Set(temporal.map(column => column.name));
  for (const column of temporal) {
    const extra = rows.find(row => row.name === column.name)?.extra;
    if (typeof extra !== 'string') { bad.add(column.name); continue; }
    const raw = extra.replace(/\bDEFAULT_GENERATED\b/ig, '').trim(), expression = /^on\s+update\s+(.+)$/is.exec(raw)?.[1];
    const timestamp = expression && readControlledTimestampDefault(expression);
    const actual = raw === '' ? null : timestamp ? { kind: 'expression' as const, expression: 'current-timestamp' as const, precision: timestamp.precision } : undefined;
    if (!sameColumnOnUpdate(readColumnOnUpdate(column), actual, column.type.raw)) bad.add(column.name);
  }
  return bad;
}

/** 预览和投递前分别核目录，不允许调用者绕过get的只读属性。 */
function assertOnUpdateCatalog(patches: readonly ColumnPatch[], refs: Map<string, string>, unreliable: Set<string>): void {
  for (const patch of patches) if (patch.kind === 'alter' && Object.hasOwn(patch.changes, 'onUpdate') && unreliable.has(refs.get(patch.columnRef)!)) throw new Error('自动更新时间目录与原定义不一致，未发送结构修改');
}

/** 按新列继承的表编码或已有列实际编码，在预览及提交前逐字节核对文字常量。 */
async function verifyColumnTextDefaults(context: ColumnTaskContext, patches: readonly ColumnPatch[], read: DefinitionRead, refs: ReadonlyMap<string, string>, verifyExisting: boolean) {
  const document = verifyExisting ? documentOf(read) : undefined;
  const encodings = new Map(read.encodings.map(encoding => [encoding.name, encoding.charset]));
  const literals: { name: string; value: string; charset: string; maxBytes?: number }[] = [];
  for (const patch of patches) {
    if (patch.kind === 'drop' || patch.kind === 'alter' && !verifyExisting) continue;
    const added = patch.kind === 'add', value = added ? patch.default : patch.changes.default;
    if (value?.kind !== 'literal' || value.valueType !== 'text') continue;
    const name = added ? patch.name : refs.get(patch.columnRef);
    if (name === undefined) throw Error('默认值字段无法对应原目录');
    const type = added ? ('type' in patch.type ? patch.type.type : undefined) :
      patch.changes.type?.kind === 'large' ? patch.changes.type.type : document?.columnsByName.get(name)?.type.raw;
    if (!type || !/^(?:CHAR|VARCHAR|(?:TINY|MEDIUM|LONG)?TEXT)\b/i.test(type)) continue;
    const charset = added ? read.tableEncoding.charset : encodings.get(name);
    if (!charset || !/^[A-Za-z0-9_]{1,64}$/.test(charset)) throw Error('无法核对字段默认值的目标字符集：' + name);
    literals.push({ name, value: value.value, charset, maxBytes: textColumnByteLimit(type) });
  }
  if (!literals.length) return;
  const keys = literals.map((_, index) => 'v' + index);
  // 绑定原始 UTF-8 字节，避免准备语句先按目标字符集推断并转换参数。
  const sql = 'SELECT ' + literals.map(({ charset, maxBytes }, index) => {
    const converted = `CONVERT(CONVERT(CAST(? AS BINARY) USING utf8mb4) USING ${charset})`;
    const roundTrip = `CAST(CONVERT(${converted} USING utf8mb4) AS BINARY) <=> CAST(? AS BINARY)`;
    return '(' + roundTrip + (maxBytes ? ` AND OCTET_LENGTH(${converted}) <= ${maxBytes}` : '') + ') AS ' + keys[index];
  }).join(', ');
  const parameters = literals.flatMap(({ value, maxBytes }) => {
    const bytes = Buffer.from(value, 'utf8');
    return maxBytes ? [bytes, bytes, bytes] : [bytes, bytes];
  });
  const { rows } = await columnTaskQuery<Record<string, number | string>[]>(context, sql, undefined, parameters);
  if (rows.length !== 1 || Object.keys(rows[0]).length !== keys.length) throw Error('目标字符集默认值核验回包不完整');
  const mismatch = literals.find((_, index) => ![1, '1'].includes(rows[0][keys[index]]));
  if (mismatch) throw Error('字段默认值无法无损写入目标表字符集或超出列容量：' + mismatch.name);
}

/** 用原始快照的声明核对最终容量，不能让跨库入口传入任意类型转换或额外列操作。 */
function assertNetworkColumnPatches(snapshot: Snapshot, patches: readonly ColumnPatch[]) {
  const document = documentOf(snapshot);
  const occupied = new Set([...document.columnsByName.keys()].map(name => name.toLowerCase()));
  for (const patch of patches) {
    if (patch.kind === 'add') continue;
    if (patch.kind !== 'alter' || Object.keys(patch.changes).some(key => !['name', 'type', 'nullable', 'default'].includes(key)))
      throw Error('跨库字段核对只支持补列、改名、扩容、默认值和可空性变更');
    // 不允许覆盖原列、互换列名或把多个字段合到同一名称。
    if (patch.changes.name !== undefined) {
      const key = patch.changes.name.toLowerCase();
      if (occupied.has(key)) throw Error('跨库字段改名的目标名称已被占用');
      occupied.add(key);
    }
    const next = patch.changes.type;
    if (!next) continue;
    const current = document.columnsByName.get(snapshot.refs.get(patch.columnRef) ?? '');
    const storage = current && sqliteNetworkWidening(current.type.raw, 'mysql');
    if (!storage || !('type' in next) || next.type !== mysqlStorageTypes[storage].type || 'unsigned' in next && next.unsigned)
      throw Error('跨库字段同步只能在同类普通字段上扩容');
  }
}

/** 检查旧 NULL，收紧非空或扩容时在独立会话启用严格模式，防止并发写入和隐式转换悄悄改值。 */
async function prepareNetworkColumnChanges(context: ColumnTaskContext, preview: LegacyPreview, mode: string): Promise<string> {
  const names = preview.patches.flatMap(patch => patch.kind === 'alter' && patch.changes.nullable === false
    ? [preview.snapshot.refs.get(patch.columnRef)!] : []);
  if (names.length) {
    const target = preview.snapshot.target;
    const existingNull = names.map(name => identifier(name) + ' IS NULL').join(' OR ');
    const { rows } = await columnTaskQuery<unknown[]>(context, `SELECT 1 FROM ${qualified(target.database, target.table)} WHERE ${existingNull} LIMIT 1`);
    if (rows.length) throw Error('目标字段仍有 NULL 记录，请先处理旧值再设为 NOT NULL');
  } else if (!preview.patches.some(patch => patch.kind === 'alter' && patch.changes.type)) return mode;
  const preserved = tableColumnAutoIncrementExecutionMode(mode);
  const executionMode = preserved.toUpperCase().split(',').includes('STRICT_ALL_TABLES') ? preserved : preserved + ',STRICT_ALL_TABLES';
  if (executionMode === mode) return mode;
  await columnTaskQuery(context, `SET SESSION sql_mode = '${executionMode}'`);
  const actual = (await columnTaskQuery<{ sqlMode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS sqlMode')).rows;
  if (actual.length !== 1 || typeof actual[0].sqlMode !== 'string' || !sameTableColumnAutoIncrementMode(actual[0].sqlMode, executionMode))
    throw Error('无法确认执行会话的严格 SQL 模式');
  return executionMode;
}

/** 精确十进制规范化只操作字符串和有界指数，不经过 JS 浮点。 */
function exactNumber(value: string): string | undefined {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,5}))?$/.exec(value);
  if (!match || !(match[2] || match[3])) return undefined;
  let digits = (match[2] + (match[3] ?? '')).replace(/^0+/, '');
  if (!digits) return '0';
  let exponent = Number(match[4] ?? 0) - (match[3]?.length ?? 0);
  const zeros = /0+$/.exec(digits)?.[0].length ?? 0; digits = digits.slice(0, digits.length - zeros); exponent += zeros;
  return (match[1] === '-' ? '-' : '') + digits + 'e' + exponent;
}
/** 只核验受控默认值；陌生表达式规范化保持未核验，不能猜等价或执行 INSERT 探测。 */
function defaultMatches(request: ColumnDefaultPatch, column: TableColumnDefinition, context: TableDefinitionContext, encoding?: ColumnEncoding): boolean {
  let actual: ReadColumnDefault = column.default;
  if (actual.kind === 'expression') {
    let tokens = tableDefinitionTokens(actual.sql, context);
    // 只解包完整单文字量的规范外括号；剩余任何运算、未知引导器、函数或执行注释都不匹配。
    while (tokens[0]?.kind === 'symbol' && tokens[0].value === '(' && tokens.at(-1)?.kind === 'symbol' && tokens.at(-1)?.value === ')') tokens = tokens.slice(1, -1);
    const first = tokens[0];
    if (tokens.length === 1 && first.kind === 'string') actual = { kind: 'literal', valueType: 'text', value: first.value };
    else if (tokens.length === 1 && first.kind === 'number' && /^0x[0-9a-f]+$/i.test(first.value)) actual = { kind: 'literal', valueType: 'binary', value: first.value.slice(2), encoding: 'hex' };
    else if (tokens.length === 1 && first.kind === 'number' && /^0b[01]+$/i.test(first.value)) actual = { kind: 'literal', valueType: 'binary', value: first.value.slice(2), encoding: 'bits' };
    else if (tokens.length === 1 && first.kind === 'number' && /^[0-9]+(?:\.[0-9]*)?(?:e[+-]?[0-9]+)?$/i.test(first.value)) actual = { kind: 'literal', valueType: 'number', value: first.value };
    else if (tokens.length === 2 && first.kind === 'word' && tokens[1].kind === 'string') {
      if (first.value.toUpperCase() === 'X' && /^(?:[0-9a-f]{2})*$/i.test(tokens[1].value)) actual = { kind: 'literal', valueType: 'binary', value: tokens[1].value, encoding: 'hex' };
      else if (first.value.toUpperCase() === 'B' && /^[01]+$/.test(tokens[1].value)) actual = { kind: 'literal', valueType: 'binary', value: tokens[1].value, encoding: 'bits' };
      // MySQL 8 的 TEXT DEFAULT 会规范为 (_utf8mb4'...')；只有真实列目录确认同字符集才核对 UTF-8 值。
      else if (context.dialect === 'mysql' && first.value.toLowerCase() === '_utf8mb4' && encoding?.charset === 'utf8mb4' && encoding.collation?.startsWith('utf8mb4_')) actual = { kind: 'literal', valueType: 'text', value: tokens[1].value };
    }
  }
  // 直接文字量与括号规范形态遵循相同引导器限制，不能因解析分支不同绕过字符集核验。
  if (actual.kind === 'literal' && actual.valueType === 'text' && actual.introducer !== undefined && !(context.dialect === 'mysql' && actual.introducer.toLowerCase() === '_utf8mb4' && encoding?.charset === 'utf8mb4' && encoding.collation?.startsWith('utf8mb4_'))) return false;
  if (request.kind === 'none') return actual.kind === 'none' || (actual.kind === 'null' && column.nullable !== false);
  if (request.kind === 'null') return actual.kind === 'null' ||
    actual.kind === 'none' && column.nullable === true && mysqlNullableDefaultUsesDefinition(column.type.raw, context);
  if (request.kind === 'expression') {
    const parsed = actual.kind === 'expression' ? readControlledTimestampDefault(actual.sql) : undefined;
    return Boolean(parsed && parsed.precision === (request.precision ?? Number(/\((\d+)\)/.exec(column.type.raw)?.[1] ?? 0)));
  }
  if (actual.kind !== 'literal') return false;
  if (request.valueType === 'binary') {
    if (actual.valueType !== 'binary') return false;
    if (/^BIT\b/i.test(column.type.raw)) return BigInt('0x' + (request.value || '0')) === BigInt((actual.encoding === 'bits' ? '0b' : '0x') + (actual.value || '0'));
    const hex = actual.encoding === 'bits' ? BigInt('0b' + (actual.value || '0')).toString(16).padStart(Math.ceil(actual.value.length / 8) * 2, '0') : actual.value.padStart(Math.ceil(actual.value.length / 2) * 2, '0');
    return hex.toLowerCase() === request.value.toLowerCase();
  }
  if (request.valueType === 'text') return actual.valueType === 'text' && actual.value === request.value && Buffer.from(actual.value, 'utf8').toString('utf8') === actual.value;
  const requested = request.valueType === 'boolean' ? request.value === 'true' ? '1' : '0' : request.value;
  const observed = actual.valueType === 'boolean' ? actual.value === 'true' ? '1' : '0' : actual.value;
  if (/^(?:FLOAT|DOUBLE|REAL)\b/i.test(column.type.raw) && exactNumber(requested) !== undefined && exactNumber(observed) !== undefined &&
      Number.isFinite(Number(requested)) && Number.isFinite(Number(observed))) return Object.is(Number(requested), Number(observed));
  if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|DECIMAL|NUMERIC|FLOAT|DOUBLE|REAL|BOOL|BOOLEAN)\b/i.test(column.type.raw)) return exactNumber(requested) !== undefined && exactNumber(requested) === exactNumber(observed);
  return requested === observed;
}
/** 受控类型比较容忍服务器省略零小数秒；不忽略 unsigned、枚举大小写或数值精度。 */
function typeMatches(request: ColumnTypePatch, column: TableColumnDefinition, context: TableDefinitionContext, encoding?: ColumnEncoding): boolean {
  const actual = editableColumnType(column, context, encoding); if (!actual) return false;
  const normalize = (value: ColumnTypePatch) => value.kind === 'temporal' && !['DATE', 'YEAR'].includes(value.type) ? { ...value, precision: value.precision ?? 0 } : value;
  return JSON.stringify(normalize(request)) === JSON.stringify(normalize(actual));
}

/** 首批后核验只在全部字段名/位次及未动定义均得到证据时成立；无法证明时返回已完成但需人工核对。 */
function verifyAfter(preview: LegacyPreview, document: TableColumnDefinitionDocument, read: DefinitionRead): boolean {
  // SHOW CREATE 文本相同不证明危险表达式求值未变，任何存续风险都不能报告完整核验。
  if (tableColumnDefaultRisks(document).length || document.columns.some(hasUnprovenBinaryDefault)) return false;
  if (JSON.stringify(document.columns.map(column => column.name)) !== JSON.stringify(preview.plan.finalColumns.map(column => column.name))) return false;
  const original = documentOf(preview.snapshot);
  const constraints = document.items.filter(item => item.kind === 'constraint').map(item => item.raw);
  if (constraints.length !== preview.plan.preserved.constraints.length || constraints.some((value, index) => !sameFragment(value, preview.plan.preserved.constraints[index], document.context))) return false;
  if (!sameFragment(document.tail.raw, original.tail.raw, document.context)) return false;
  const changed = new Set(preview.patches.filter(patch => patch.kind !== 'add').map(patch => (patch as Exclude<ColumnPatch, { kind: 'add' }>).columnRef));
  for (const [ref, name] of preview.snapshot.refs) if (!changed.has(ref)) {
    const before = original.columnsByName.get(name), after = document.columnsByName.get(name);
    if (!before || !after || !sameFragment(before.raw, after.raw, document.context)) return false;
  }
  // 目标列的语义核验交给下面的独立受控投影；无法比较的服务器规范化不伪报成功核验。
  for (const patch of preview.patches) {
    if (patch.kind === 'drop') continue;
    const changes = patch.kind === 'add' ? patch : patch.changes;
    const beforeName = patch.kind === 'add' ? undefined : preview.snapshot.refs.get(patch.columnRef);
    const name = patch.kind === 'add' ? patch.name : patch.changes.name ?? beforeName!;
    const after = document.columnsByName.get(name); if (!after) return false;
    const before = beforeName ? original.columnsByName.get(beforeName) : undefined;
    const beforeEncoding = preview.snapshot.encodings.find(column => column.name === beforeName);
    const afterEncoding = read.encodings.find(column => column.name === name);
    // 字符串类型的继承属性以真实目录为证；不能仅因为服务器补 COLLATE 就忽略实际排序规则改变。
    const expectedEncoding = beforeEncoding?.charset ? beforeEncoding : preview.snapshot.tableEncoding;
    const inheritedEncoding = afterEncoding?.charset === expectedEncoding.charset && afterEncoding?.collation === expectedEncoding.collation;
    const addedEncodingAttribute = (kind: string): boolean => ['charset', 'collation'].includes(kind) && inheritedEncoding && !before?.attributes.some(attribute => attribute.kind === kind);
    // 跨族类型转换可把未改数字默认值 7 规范为字符串 '7'；仅已知默认语义可比较，不放宽复杂表达式。
    const priorDefault = before?.default;
    const defaultCanonicalized = Boolean(changes.type && priorDefault && (priorDefault.kind === 'none' || priorDefault.kind === 'null' || (priorDefault.kind === 'literal' && priorDefault.introducer === undefined && priorDefault.valueType !== 'binary')) && defaultMatches(priorDefault as ColumnDefaultPatch, after, document.context, afterEncoding));
    // JSON是明确请求的类型：MariaDB必须同时证明LONGTEXT、固定编码及本列完整JSON_VALID；旁列和其它类型不豁免。
    const addedJson = patch.kind === 'add' && patch.type.kind === 'json' && typeMatches(patch.type, after, document.context, afterEncoding);
    const jsonEncoding = addedJson && !!afterEncoding && (afterEncoding.charset === 'utf8mb4' && afterEncoding.collation === 'utf8mb4_bin' || document.context.dialect === 'mysql' && afterEncoding.charset === null && afterEncoding.collation === null);
    const jsonAttribute = (kind: string): boolean => jsonEncoding && document.context.dialect === 'mariadb' && ['charset', 'collation', 'check'].includes(kind);
    // 新增字段没有旧片段可作证据；出现未请求的生成、自增或其它属性时不能报完整核验成功。
    if (patch.kind === 'add' && after.attributes.some(attribute => !['nullable', 'default', 'comment'].includes(attribute.kind) && !(attribute.kind === 'on-update' && patch.onUpdate != null) && !(attribute.kind === 'generated' && patch.generated !== undefined) && !addedEncodingAttribute(attribute.kind) && !jsonAttribute(attribute.kind))) return false;
    if (patch.kind === 'add' && patch.generated) {
      const generated = readGeneratedColumnDefinition(document, after.name);
      if (!preview.generated || !generated || generated.storage !== patch.generated.storage || !sameGeneratedColumnExpression(document, patch.generated.expression, generated.expression, after.ordinal)) return false;
    }
    if (patch.kind === 'alter' && patch.changes.generation) {
      const generated = readGeneratedColumnDefinition(document, after.name), originalGenerated = before && readGeneratedColumnDefinition(original, before.name);
      if (!preview.generated || !generated || !originalGenerated || generated.storage !== originalGenerated.storage || !sameGeneratedColumnExpression(document, patch.changes.generation.expression, generated.expression, after.ordinal)) return false;
    }
    if (patch.kind === 'add' && !sameColumnOnUpdate(readColumnOnUpdate(after), patch.onUpdate ?? null, after.type.raw)) return false;
    if (afterEncoding?.charset && !inheritedEncoding && !jsonEncoding) return false;
    if (changes.nullable !== undefined && after.nullable !== changes.nullable) return false;
    if (changes.comment !== undefined && (after.comment ?? '') !== changes.comment) return false;
    // 原字段的未改属性逐项相等；专用改名不会要求重述危险表达式。
    if (beforeName) {
      const before = original.columnsByName.get(beforeName)!;
      const changedAttribute = (kind: string) => (['nullable', 'default', 'comment'].includes(kind) && Object.hasOwn(changes, kind)) || (kind === 'on-update' && Object.hasOwn(changes, 'onUpdate')) || (kind === 'generated' && patch.kind === 'alter' && patch.changes.generation !== undefined);
      const retained = (column: TableColumnDefinition) => column.attributes.filter(attribute => !changedAttribute(attribute.kind) && !(attribute.kind === 'default' && defaultCanonicalized) && !(column === after && addedEncodingAttribute(attribute.kind)));
      if (retained(before).length !== retained(after).length) return false;
      for (const attribute of before.attributes) {
        if (changedAttribute(attribute.kind)) continue;
        if (attribute.kind === 'default' && defaultCanonicalized) continue;
        const current = after.attributes.find(item => item.kind === attribute.kind);
        if (!current || !sameFragment(attribute.raw, current.raw, document.context)) return false;
      }
      if (!changes.type && !sameFragment(before.type.raw, after.type.raw, document.context)) return false;
    }
    if (changes.type && !typeMatches(changes.type, after, document.context, afterEncoding)) return false;
    if (changes.default && !defaultMatches(changes.default, after, document.context, afterEncoding)) return false;
    if (patch.kind === 'alter' && Object.hasOwn(patch.changes, 'onUpdate') && !sameColumnOnUpdate(readColumnOnUpdate(after), patch.changes.onUpdate, after.type.raw)) return false;
  }
  return true;
}

/** 快照和一次性预览只保留内存；任何失败都不自动重放 DDL，也不持有预览连接。 */
export class TableColumnPatchTasks {
  private readonly snapshots: StructureCacheScope<Snapshot>;
  private readonly previews: StructureCacheScope<Preview>;
  /** 仅持有在途get；连接释放后，关闭阶段的晚回包不能重新登记能力。 */
  private readonly pendingReads = new Set<{ connectionId: string }>();
  constructor(private readonly host: ColumnTaskHost, private readonly now: () => number = () => Date.now(), private readonly cache = new StructurePatchCache(now)) {
    this.snapshots = cache.scope('columns', 'snapshot', value => ({ connectionId: value.target.connectionId, expires: value.expires, bytes: value.bytes }));
    this.previews = cache.scope('columns', 'preview', value => ({ connectionId: value.snapshot.target.connectionId, expires: value.expires, bytes: value.bytes }));
  }

  /** 关闭或连接重配后销毁对应能力令牌，不影响任何用户 SQL 会话。 */
  release(connectionId?: string): void {
    for (const pending of this.pendingReads) if (!connectionId || pending.connectionId === connectionId) this.pendingReads.delete(pending);
    for (const [id, snapshot] of this.snapshots) if (!connectionId || snapshot.target.connectionId === connectionId) this.snapshots.delete(id);
    for (const [id, preview] of this.previews) if (!connectionId || preview.snapshot.target.connectionId === connectionId) this.previews.delete(id);
  }
  /** 显式释放只销毁所给能力令牌；不接受客户端连接目标扩大清理范围。 */
  releaseTokens(input: { snapshotId?: string; previewToken?: string }): void {
    if (input.snapshotId) {
      const snapshot = this.snapshots.get(input.snapshotId); this.snapshots.delete(input.snapshotId);
      if (snapshot) for (const [token, value] of this.previews) if (value.snapshot === snapshot) this.previews.delete(token);
    }
    if (input.previewToken) this.previews.delete(input.previewToken);
  }
  /** 到期清理后执行整体容量检查，不静默驱逐仍有效的预览。 */
  private capacity(bytes: number, kind: 'snapshot' | 'preview'): void {
    this.cache.capacity(bytes, kind);
  }
  /** 基础容量失败仍抛出；只有同步检查中的附加数据超额可关闭新能力，不吞任何reader错误。 */
  private fitsAdditional(baseBytes: number, additionalBytes: number): boolean {
    if (!Number.isSafeInteger(additionalBytes) || additionalBytes < 0) throw new Error('列排序规则附加缓存计量无效');
    this.capacity(baseBytes, 'snapshot');
    try { this.capacity(baseBytes + additionalBytes, 'snapshot'); return true; } catch { return false; }
  }
  /** 主进程配置修订必须是可信非负整数；客户端无此公开字段。 */
  private revision(revision: unknown): number {
    if (!Number.isSafeInteger(revision) || Number(revision) < 0) throw new Error('缺少可信连接配置修订');
    return revision as number;
  }
  /** 读取完成后立即关闭结构连接，返回的快照不拥有网络资源。 */
  async get(input: TableColumnGetInput, revision: unknown): Promise<TableColumnGetOutput> {
    const currentRevision = this.revision(revision), progress = initialProgress();
    const pending = { connectionId: input.connectionId }; this.pendingReads.add(pending);
    let snapshot!: Snapshot;
    let baseBytes = 0, baseColumns: TableColumnView[] = [];
    try {
      const output = await this.host.run(input.connectionId, input.taskId, async context => {
        progress.phase = 'reading'; context.report();
        const target = { connectionId: input.connectionId, database: input.database, table: input.table };
        const read = await readDefinition(context, target, true), document = documentOf(read), risks = tableColumnDefaultRisks(document);
        const refs = new Map(document.columns.map(column => [randomUUID(), column.name]));
        const unreliable = await onUpdateCatalog(context, target, document);
        const bytes = Buffer.byteLength(read.source) + Buffer.byteLength(JSON.stringify([...refs])) + Buffer.byteLength(JSON.stringify(read.nullability)) + Buffer.byteLength(JSON.stringify(read.encodings)) + 2048;
        this.capacity(bytes, 'snapshot');
        baseBytes = bytes; baseColumns = views(document, refs, read.serverVersion, unreliable, read.encodings);
        const collationRead = await readColumnCollationTaskFacts(context, target, read, { columns: refs, indexes: new Map() });
        let collation = collationRead.kind === 'ready' ? collationRead.value : undefined;
        let columns = baseColumns, catalog: TableColumnGetOutput['collationCatalog'];
        let additional = 0;
        if (collation) {
          columns = await columnCollationTaskViews(baseColumns, read, collation, context); catalog = columnCollationTaskCatalog(collation);
          additional = collation.bytes + Buffer.byteLength(JSON.stringify(catalog)) + Buffer.byteLength(JSON.stringify(columns.map(column => column.collation ?? null)));
          if (!this.fitsAdditional(baseBytes, additional)) { collation = undefined; columns = baseColumns; catalog = undefined; additional = 0; }
        }
        const generatedRead = await readGeneratedColumnFacts(context, target, read);
        let generated = generatedRead.kind === 'ready' ? generatedRead.value : undefined;
        const generatedReason = generatedRead.kind === 'unavailable' ? generatedRead.reason : '生成列附加证据超过共享缓存预算，请关闭旧结构窗口后重新读取';
        const generatedFacts = generated, generationAccessFor = generatedFacts ? generationAccess(document, read.serverVersion) : undefined;
        const generatedColumns = generatedFacts ? columns.map(column => { const generation = generationView(document, column.name, read.serverVersion, generatedFacts, generationAccessFor); return { ...column, ...(generation ? { generation } : {}), ...(generatedFacts.references.includes(column.name) ? { generatedReference: true } : {}) }; }) : columns;
        let generatedBytes = generated ? generated.bytes + Buffer.byteLength(JSON.stringify(generated.references)) + Buffer.byteLength(JSON.stringify(generatedColumns.map(column => column.generation ?? null))) + 2048 : 0;
        if (generated && !this.fitsAdditional(baseBytes + additional, generatedBytes)) { generated = undefined; generatedBytes = 0; }
        if (generated) columns = generatedColumns;
        const autoRead = await readTableColumnAutoIncrementFacts(context, target, read, { columns: refs, indexes: new Map() });
        let autoIncrement = autoRead.kind === 'ready' ? autoRead.value : undefined;
        let autoColumns = columns.map(column => ({ ...column, autoIncrement: tableColumnAutoIncrementAccess(document, column.name, autoIncrement) }));
        let autoBytes = (autoIncrement?.bytes ?? 0) + Buffer.byteLength(JSON.stringify(autoColumns.map(column => column.autoIncrement)));
        if (!this.fitsAdditional(baseBytes + additional + generatedBytes, autoBytes)) {
          autoIncrement = undefined; autoColumns = columns.map(column => ({ ...column, autoIncrement: tableColumnAutoIncrementAccess(document, column.name) }));
          autoBytes = Buffer.byteLength(JSON.stringify(autoColumns.map(column => column.autoIncrement)));
        }
        columns = autoColumns;
        const encodingRead = input.includeEncodingFacts === true ? await readColumnEncodingFacts(context, target, read, {columns:refs,indexes:new Map()}, autoIncrement) : undefined;
        let encoding = encodingRead?.kind === 'ready' ? encodingRead.value : undefined, encodingBytes = encoding ? encoding.bytes + Buffer.byteLength(JSON.stringify(encoding.catalog.candidates)) + 4096 : 0;
        if (encoding && !this.fitsAdditional(baseBytes + additional + generatedBytes + autoBytes, encodingBytes)) { encoding = undefined; encodingBytes = 0; }
        if (encoding) columns = encodingViews(columns, encoding);
        else if (input.includeEncodingFacts === true) columns = columns.map(column => { const current = read.encodings.find(value => value.name === column.name); return current?.charset && current.collation ? {...column,encoding:{current:{charset:current.charset,collation:current.collation},access:{editable:false,reason:columnEncodingMessages.unavailable}}} : column; });
        context.checkCancelled();
        if (!this.pendingReads.has(pending)) throw new Error('字段读取期间连接已释放或修订变化；未登记快照');
        snapshot = { ...read, id: randomUUID(), target, revision: currentRevision, expires: this.now() + columnTaskLimits.ttlMs, refs, bytes: baseBytes + additional + generatedBytes + autoBytes + encodingBytes, ...(collation ? { collation } : {}), ...(generated ? { generated } : {}), ...(autoIncrement ? { autoIncrement } : {}), ...(encoding ? { encoding } : {}) };
        return { target, snapshotId: snapshot.id, ddlHash: hash(read.source), expiresAt: new Date(snapshot.expires).toISOString(), columns, generatedAccess: generated ? { editable: true } : { editable: false, reason: generatedReason }, ...(catalog ? { collationCatalog: catalog } : {}), ...(encoding ? { encodingCatalog: encoding.catalog.candidates.filter(pair=>pair.charset!=='binary').map(pair=>({...pair})) } : {}), warnings: [...(risks.length ? [tableColumnDefaultRiskMessage(risks)] : []), ...(document.columns.some(hasUnprovenBinaryDefault) ? ['二进制文本默认值不能证明原始字节（字段：' + document.columns.filter(hasUnprovenBinaryDefault).map(column => JSON.stringify(column.name)).join('、') + '），目标列不能重述或导出结构；旁列及专用默认值操作仍可预览，成功后完整定义需人工核对。'] : []), read.originalMode === read.normalizedMode ? '结构读取使用独立短会话，未修改查询标签。' : '专用结构会话已去除隐藏定义的兼容模式；原查询标签模式未变。', '执行前重核仍存在外部 DDL 并发窗口，请在维护时段暂停并行结构修改。'], capabilities: { dialect: read.context.dialect, serverVersion: read.serverVersion, maxDecimalScale: read.context.dialect === 'mariadb' ? 38 as const : 30 as const } };
      }, { label: '读取字段定义', columnPatch: progress });
      if (!this.pendingReads.has(pending) || snapshot.expires <= this.now()) throw new Error('字段快照已释放或过期，未登记能力令牌');
      // 严格关闭期间其它任务可能占用容量；仅新附加事实放弃，原基础快照仍须真实通过容量检查。
      if ((snapshot.collation || snapshot.generated || snapshot.autoIncrement || snapshot.encoding) && !this.fitsAdditional(baseBytes, snapshot.bytes - baseBytes)) {
        delete snapshot.collation; delete snapshot.generated; delete snapshot.autoIncrement; delete snapshot.encoding; snapshot.bytes = baseBytes; output.columns = baseColumns; delete output.collationCatalog; delete output.encodingCatalog;
        output.generatedAccess = { editable: false, reason: '生成列附加证据超过共享缓存预算，请关闭旧结构窗口后重新读取' };
      }
      this.capacity(snapshot.bytes, 'snapshot'); this.snapshots.set(snapshot.id, snapshot);
      output.target = { ...snapshot.target };
      Object.assign(output, { definitionContext: { originalSqlMode: snapshot.originalMode, sqlMode: snapshot.normalizedMode, characterSetConnection: 'utf8mb4', collationConnection: 'utf8mb4_bin', sqlQuoteShowCreate: true } });
      return output;
    } finally { this.pendingReads.delete(pending); }
  }
  /** 预览基于当前真实定义生成有界 SQL；令牌不包含客户端 SQL，也不保留连接。 */
  async preview(input: TableColumnPreviewInput, revision: unknown): Promise<TableColumnPreviewOutput> {
    const snapshot = this.snapshots.get(input.snapshotId);
    if (!snapshot || snapshot.expires <= this.now()) throw new Error('字段快照已失效，请重新读取');
    if (snapshot.revision !== this.revision(revision)) throw new Error('连接配置已变化，请重新读取字段定义');
    const patches = validateColumnPatches(input.patches, snapshot.context.dialect === 'mariadb' ? 38 : 30), progress = initialProgress();
    if (input.verifyExistingValues) assertNetworkColumnPatches(snapshot, patches);
    let value!: Preview; const token = randomUUID();
    const output = await this.host.run(snapshot.target.connectionId, input.taskId, async context => {
      progress.phase = 'rechecking'; context.report();
      const read = await readDefinition(context, snapshot.target, true); assertSnapshot(snapshot, read);
      if (patches.some(patch => patch.kind === 'alter' && Object.hasOwn(patch.changes, 'onUpdate'))) assertOnUpdateCatalog(patches, snapshot.refs, await onUpdateCatalog(context, snapshot.target, documentOf(read)));
      if (this.snapshots.get(input.snapshotId) !== snapshot || snapshot.expires <= this.now()) throw new Error('字段快照已释放或过期，未创建新预览');
      const encodingPatch = patches.find(patch => patch.kind === 'alter' && Object.hasOwn(patch.changes, 'encoding'));
      if (encodingPatch?.kind === 'alter') {
        if (!snapshot.encoding || !encodingPatch.changes.encoding) throw Error(columnEncodingMessages.unavailable);
        const fresh = await readColumnEncodingFacts(context, snapshot.target, read, indexReferenceNames(snapshot.encoding.core.indexes));
        if (fresh.kind !== 'ready') throw Error(fresh.reason);
        assertColumnEncodingUnchanged(snapshot.encoding, fresh.value);
        const plan = buildColumnEncodingPlan(fresh.value, encodingPatch.columnRef, encodingPatch.changes.encoding);
        await checkColumnEncodingRoundtrip(context, plan);
        if (this.snapshots.get(snapshot.id) !== snapshot || snapshot.expires <= this.now()) throw Error('列编码快照已释放或过期，未发布预览');
        const bytes = snapshot.bytes + fresh.value.bytes + Buffer.byteLength(evidenceJson([plan,patches])) + 2048;
        this.capacity(bytes,'preview'); value = { kind:'encoding', snapshot, plan, patches, encoding:fresh.value, expires:Math.min(snapshot.expires,this.now()+columnTaskLimits.ttlMs),bytes };
        return {previewToken:token,expiresAt:new Date(value.expires).toISOString(),target:{...snapshot.target},ddlHash:hash(snapshot.source),sql:plan.sql,changes:[{columnRef:encodingPatch.columnRef,description:'转换指定字符列的字符集和排序规则'}],warnings:plan.warnings,requiredAcknowledgements:['ddl-implicit-commit','external-ddl-window',...plan.requiredAcknowledgements],concurrencyPolicy:'recheck-before-ddl' as const};
      }
      const autoPatch = patches.find(patch => patch.kind === 'alter' && Object.hasOwn(patch.changes, 'autoIncrement'));
      if (autoPatch?.kind === 'alter') {
        if (!snapshot.autoIncrement || typeof autoPatch.changes.autoIncrement !== 'boolean') throw Error('原快照没有完整列自增能力，请重新读取；未发送DDL');
        const fresh = await readTableColumnAutoIncrementFacts(context, snapshot.target, read, indexReferenceNames(snapshot.autoIncrement.indexes));
        if (fresh.kind !== 'ready') throw Error('列自增真实目录或实体身份已不可用，请重新读取；未发送DDL');
        assertTableColumnAutoIncrementUnchanged(snapshot.autoIncrement, fresh.value);
        const name = snapshot.refs.get(autoPatch.columnRef); if (!name) throw Error('列自增目标不在原字段快照内');
        const plan = planTableColumnAutoIncrement(documentOf(read), fresh.value, autoPatch.columnRef, name, autoPatch.changes.autoIncrement, snapshot.target.database, read.normalizedMode);
        if (this.snapshots.get(input.snapshotId) !== snapshot || snapshot.expires <= this.now()) throw Error('字段快照已释放或过期，未创建列自增预览');
        const bytes = snapshot.bytes + fresh.value.bytes + Buffer.byteLength(evidenceJson([plan, patches])) + 2048;
        this.capacity(bytes, 'preview');
        value = { kind: 'auto-increment', snapshot, plan, patches, autoIncrement: fresh.value, expires: Math.min(snapshot.expires, this.now() + columnTaskLimits.ttlMs), bytes };
        return { previewToken: token, expiresAt: new Date(value.expires).toISOString(), target: { ...snapshot.target }, ddlHash: hash(snapshot.source), sql: plan.sql, changes: [{ columnRef: autoPatch.columnRef, description: autoPatch.changes.autoIncrement ? '启用现有整数列自增属性' : '取消现有整数列自增属性' }], warnings: plan.warnings, requiredAcknowledgements: ['ddl-implicit-commit', 'external-ddl-window', ...plan.requiredAcknowledgements], concurrencyPolicy: 'recheck-before-ddl' as const };
      }
      const collationPatch = patches.find(patch => patch.kind === 'alter' && Object.hasOwn(patch.changes, 'collation'));
      if (collationPatch?.kind === 'alter') {
        if (!snapshot.collation || !collationPatch.changes.collation) throw new Error('原快照没有完整列排序规则能力，请重新读取');
        const fresh = await readColumnCollationTaskFacts(context, snapshot.target, read, snapshot.collation.facts.references);
        if (fresh.kind !== 'ready') throw new Error('列排序规则能力已不可用，请重新读取；未发送DDL');
        assertColumnCollationTaskUnchanged(snapshot.collation, fresh.value);
        const plan = buildColumnCollationExecutionPlan(fresh.value.facts, fresh.value.physical, collationPatch.columnRef, collationPatch.changes.collation);
        if (this.snapshots.get(input.snapshotId) !== snapshot || snapshot.expires <= this.now()) throw new Error('字段快照已释放或过期，未创建新预览');
        const bytes = snapshot.bytes + fresh.value.bytes + Buffer.byteLength(evidenceJson([plan, patches])) + 2048;
        this.capacity(bytes, 'preview');
        value = { kind: 'collation', snapshot, plan, patches, collation: fresh.value, expires: Math.min(snapshot.expires, this.now() + columnTaskLimits.ttlMs), bytes };
        return { previewToken: token, expiresAt: new Date(value.expires).toISOString(), target: { ...snapshot.target }, ddlHash: hash(snapshot.source), sql: plan.sql, changes: [{ columnRef: collationPatch.columnRef, description: '仅修改指定列的排序规则' }], warnings: [...plan.warnings, '相关查询、视图、程序和应用的比较、排序、分组及连接结果可能改变或冲突；未穷尽分析全部外部依赖。', '服务器可能重建或复制表、等待或持有锁、消耗时间及磁盘并影响读写；不承诺无锁、在线或物理表编号不变。'], requiredAcknowledgements: [...new Set(['ddl-implicit-commit', 'external-ddl-window', ...columnCollationAcknowledgements, ...plan.requiredAcknowledgements])], concurrencyPolicy: 'recheck-before-ddl' as const };
      }
      let generated: GeneratedColumnRead | undefined;
      if (patches.some(patch => patch.kind === 'add' && patch.generated !== undefined || patch.kind === 'alter' && patch.changes.generation !== undefined)) {
        if (!snapshot.generated) throw Error('原快照没有完整生成列目录与物理身份能力，请重新读取；未发送DDL');
        const fresh = await readGeneratedColumnFacts(context, snapshot.target, read);
        if (fresh.kind !== 'ready') throw Error('生成列完整目录或物理身份不能重核，请重新读取；未发送DDL');
        assertGeneratedColumnUnchanged(snapshot.generated, fresh.value); generated = fresh.value;
        for (const patch of patches) if (patch.kind === 'add' && patch.generated && compileGeneratedColumnExpression(documentOf(read), patch.generated.expression).referencedColumns.some(name => !generated!.references.includes(name))) throw Error('生成表达式引用字段没有真实目录准入；未发送DDL');
        for (const patch of patches) if (patch.kind === 'alter' && patch.changes.generation) {
          const document = documentOf(read), column = document.columnsByName.get(snapshot.refs.get(patch.columnRef) ?? '');
          if (!column || compileGeneratedColumnExpression(document, patch.changes.generation.expression, column.ordinal).referencedColumns.some(name => !generated!.references.includes(name))) throw Error('已有生成表达式引用字段没有真实目录准入；未发送DDL');
        }
      }
      const plan = buildTableColumnPatchSql(documentOf(snapshot), patches, { database: snapshot.target.database, serverVersion: snapshot.serverVersion, columnRefs: snapshot.refs });
      await verifyColumnTextDefaults(context, patches, read, snapshot.refs, input.verifyExistingValues === true);
      const bytes = snapshot.bytes + (generated?.bytes ?? 0) + Buffer.byteLength(plan.sql) + Buffer.byteLength(JSON.stringify(patches)) + 2048;
      this.capacity(bytes, 'preview'); value = { kind: 'legacy', snapshot, plan, patches, ...(generated ? { generated } : {}),
        verifyExistingValues: input.verifyExistingValues, expires: this.now() + columnTaskLimits.ttlMs, bytes };
      return { previewToken: token, expiresAt: new Date(value.expires).toISOString(), target: { ...snapshot.target }, ddlHash: hash(snapshot.source), sql: plan.sql, changes: patches.map(patch => ({ ...(patch.kind !== 'add' ? { columnRef: patch.columnRef } : {}), description: patch.kind === 'add' ? '新增字段' : patch.kind === 'drop' ? '删除字段及其数据' : '修改指定字段属性' })), warnings: plan.warnings, requiredAcknowledgements: ['ddl-implicit-commit', 'external-ddl-window', ...plan.requiredAcknowledgements], concurrencyPolicy: 'recheck-before-ddl' as const };
    }, { label: '预览字段变更', columnPatch: progress });
    if (this.snapshots.get(input.snapshotId) !== snapshot || snapshot.expires <= this.now() || value.expires <= this.now()) throw new Error('字段快照已释放或过期，未创建新预览');
    this.capacity(value.bytes, 'preview'); this.previews.set(token, value); return output;
  }
  /** 应用先消费令牌；同一短会话完成重核和唯一一次 ALTER，失败后只能由用户重新读取确认。 */
  async apply(input: TableColumnApplyInput, revision: unknown): Promise<TableColumnApplyOutput> {
    const preview = this.previews.get(input.previewToken); this.previews.delete(input.previewToken);
    if (!preview || preview.expires <= this.now()) throw new Error('字段预览已失效或已使用，请重新预览；未发送 DDL');
    const snapshot = preview.snapshot;
    if (snapshot.revision !== this.revision(revision)) throw new Error('连接配置已变化，请重新读取并预览；未发送 DDL');
    if (['ddl-implicit-commit', 'external-ddl-window', ...(preview.kind === 'collation' ? columnCollationAcknowledgements : []), ...preview.plan.requiredAcknowledgements].some(value => !input.acknowledgements.includes(value))) throw new Error('尚未确认结构变更后果；预览已消费，未发送 DDL');
    if (preview.kind === 'encoding') {
      const required = ['ddl-implicit-commit','external-ddl-window',...preview.plan.requiredAcknowledgements];
      if (input.acknowledgements.length !== required.length || new Set(input.acknowledgements).size !== required.length || input.acknowledgements.some(value=>!required.includes(value))) throw Error('列编码转换确认项与实际预览不一致；预览已消费，未发送DDL');
      return this.applyEncoding(input, preview);
    }
    if (preview.kind === 'auto-increment') {
      const required = ['ddl-implicit-commit', 'external-ddl-window', ...preview.plan.requiredAcknowledgements];
      if (input.acknowledgements.length !== required.length || new Set(input.acknowledgements).size !== required.length || input.acknowledgements.some(value => !required.includes(value))) throw Error('列自增确认项与实际预览不一致；令牌已消费，未发送DDL');
    }
    const progress = initialProgress();
    return this.host.run(snapshot.target.connectionId, input.taskId, async context => {
      progress.phase = 'rechecking'; context.report();
      const current = await readDefinition(context, snapshot.target, true); assertSnapshot(snapshot, current);
      let collationBefore: ColumnCollationTaskFacts | undefined;
      let generatedBefore: GeneratedColumnRead | undefined;
      let autoBefore: TableColumnAutoIncrementFacts | undefined;
      if (preview.kind === 'auto-increment') {
        const fresh = await readTableColumnAutoIncrementFacts(context, snapshot.target, current, indexReferenceNames(preview.autoIncrement.indexes));
        if (fresh.kind !== 'ready') throw Error('列自增目录或实体身份已不可用；未发送DDL');
        assertTableColumnAutoIncrementUnchanged(preview.autoIncrement, fresh.value);
        const patch = preview.patches[0], name = patch.kind === 'alter' ? snapshot.refs.get(patch.columnRef) : undefined;
        if (patch.kind !== 'alter' || !name || typeof patch.changes.autoIncrement !== 'boolean') throw Error('列自增私有预览类型无效；未发送DDL');
        const expected = planTableColumnAutoIncrement(documentOf(current), fresh.value, patch.columnRef, name, patch.changes.autoIncrement, snapshot.target.database, current.normalizedMode);
        if (evidenceJson(expected) !== evidenceJson(preview.plan)) throw Error('列自增计划或真实依据已变化；未发送DDL');
        autoBefore = fresh.value;
      }
      if (preview.kind === 'legacy' && preview.generated) {
        const fresh = await readGeneratedColumnFacts(context, snapshot.target, current);
        if (fresh.kind !== 'ready') throw Error('生成列目录或物理身份已不可用；未发送DDL');
        assertGeneratedColumnUnchanged(preview.generated, fresh.value);
        const expected = buildTableColumnPatchSql(documentOf(current), preview.patches, { database: snapshot.target.database, serverVersion: current.serverVersion, columnRefs: snapshot.refs });
        if (evidenceJson(expected) !== evidenceJson(preview.plan)) throw Error('生成列执行计划或原始依据已变化；未发送DDL');
        generatedBefore = fresh.value;
      }
      if (preview.kind === 'collation') {
        const fresh = await readColumnCollationTaskFacts(context, snapshot.target, current, preview.collation.facts.references);
        if (fresh.kind !== 'ready') throw new Error('列排序规则能力已不可用；未发送DDL');
        assertColumnCollationTaskUnchanged(preview.collation, fresh.value);
        const patch = preview.patches[0];
        if (patch.kind !== 'alter' || !patch.changes.collation) throw new Error('列排序规则私有预览类型无效；未发送DDL');
        const expected = buildColumnCollationExecutionPlan(fresh.value.facts, fresh.value.physical, patch.columnRef, patch.changes.collation);
        if (evidenceJson(expected) !== evidenceJson(preview.plan)) throw new Error('列排序规则计划或依据已变化；未发送DDL');
        collationBefore = fresh.value;
      }
      if (preview.patches.some(patch => patch.kind === 'alter' && Object.hasOwn(patch.changes, 'onUpdate'))) assertOnUpdateCatalog(preview.patches, snapshot.refs, await onUpdateCatalog(context, snapshot.target, documentOf(current)));
      let legacyMode = current.normalizedMode;
      if (preview.kind === 'legacy') {
        await verifyColumnTextDefaults(context, preview.patches, current, snapshot.refs, preview.verifyExistingValues === true);
        if (preview.verifyExistingValues) legacyMode = await prepareNetworkColumnChanges(context, preview, legacyMode);
      }
      if (preview.expires <= this.now()) throw new Error('预览在准备期间已过期，请重新预览；未发送 DDL');
      if (preview.kind === 'auto-increment') {
        // 先以原快照模式核完实体/目录，再仅在本结构会话追加保零模式并严格读回。
        await columnTaskQuery(context, `SET SESSION sql_mode = '${preview.plan.executionMode}'`);
        const modes = (await columnTaskQuery<{ sqlMode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS sqlMode')).rows;
        if (modes.length !== 1 || typeof modes[0].sqlMode !== 'string' || !sameTableColumnAutoIncrementMode(modes[0].sqlMode, preview.plan.executionMode)) throw Error('结构会话未完整保留原SQL模式并启用NO_AUTO_VALUE_ON_ZERO；未发送DDL');
        if (this.snapshots.get(snapshot.id) !== snapshot || preview.expires <= this.now()) throw Error('列自增快照已释放或过期；未发送DDL');
      }
      context.checkCancelled(); progress.phase = 'executing'; context.report();
      try {
        let result: ResultSetHeader;
        try {
          result = (await columnTaskQuery<ResultSetHeader>(context, preview.plan.sql, () => { if (preview.kind === 'auto-increment') this.releaseTokens({ snapshotId: snapshot.id }); progress.ddlSubmitted = true; progress.outcome = 'unknown'; context.report(); })).rows;
        } catch (error) {
          // 明确 ERR 仍不能证明非原子 DDL 的所有引擎均未改动；保守未知且绝不自动重放。
          progress.outcome = progress.ddlSubmitted ? 'unknown' : 'not-sent'; context.report(); throw error;
        }
        if (!result || typeof result.affectedRows !== 'number') throw new Error('结构命令未返回可确认的 OK 包，请核对实际定义');
        if (preview.kind === 'auto-increment' && (!Number.isSafeInteger(result.affectedRows) || result.affectedRows < 0)) throw Error('列自增未收到可确认的DDL成功响应，请核对实际定义，不要重放');
        progress.ddlCompleted = true; progress.outcome = 'succeeded'; progress.phase = 'verifying'; context.report();
        const output: TableColumnApplyOutput = { ddlSubmitted: true, ddlCompleted: true, definitionVerified: false, warnings: result.warningStatus ? [`服务器返回 ${result.warningStatus} 条结构变更警告，请核对数据转换结果。`] : [] };
        // SHOW WARNINGS 必须紧跟此 ALTER 的 OK，在任何身份/定义 SELECT 覆盖诊断之前读取。
        if (result.warningStatus) {
          try {
            const warnings = (await columnTaskQuery<{ Level: string; Code: number; Message: string }[]>(context, 'SHOW WARNINGS LIMIT 20')).rows;
            let budget = 32 * 1024;
            for (const warning of warnings.slice(0, 20)) {
              if (typeof warning.Message !== 'string' || !Number.isSafeInteger(warning.Code)) throw new Error('服务器警告格式无法识别');
              let message = warning.Message.slice(0, 2048);
              while (Buffer.byteLength(message) > budget && message.length) message = message.slice(0, Math.floor(message.length / 2));
              if (!message) break;
              budget -= Buffer.byteLength(message); output.warnings.push(`服务器警告 ${warning.Code}：${message}${message.length < warning.Message.length ? '（已截断）' : ''}`);
            }
            if (result.warningStatus > warnings.length) output.warnings.push('仅显示前 20 条警告，后续警告未全部返回。');
          } catch { output.warnings.push('DDL 已完成，但警告读取失败或被取消，不能证明没有其他数据转换后果；请人工核对。'); }
        }
        try {
          const after = await readDefinition(context, snapshot.target, false), document = documentOf(after);
          if (preview.kind === 'auto-increment') {
            if (!autoBefore) throw Error('缺少执行前真实列自增事实');
            const fresh = await readTableColumnAutoIncrementFacts(context, snapshot.target, after, indexReferenceNames(autoBefore.indexes));
            if (fresh.kind !== 'ready') throw Error('列自增后核目录或实体不能完整证明');
            context.checkCancelled();
            if (context.managed.signal?.aborted || context.managed.broken) throw Error('列自增后核连接已取消或断开');
            const verified = result.warningStatus === 0 && verifyTableColumnAutoIncrement(autoBefore, fresh.value, current, after, preview.plan);
            output.definitionVerified = progress.definitionVerified = verified;
            output.after = { ddlHash: hash(after.source), columns: views(document, snapshot.refs, after.serverVersion, new Set(), after.encodings).map(column => ({ ...column, autoIncrement: tableColumnAutoIncrementAccess(document, column.name, fresh.value) })) };
            if (autoBefore.physical.tableId !== fresh.value.physical.tableId) output.warnings.push('COPY后物理表编号已变化；已按完整定义和真实目录核验，不承诺物理ID保持。');
            if (!verified) output.verificationError = '列自增DDL已完成，但警告、执行模式或完整结构/目录后核未全部通过，请核对最新定义；不要重复执行。';
          } else if (preview.kind === 'collation') {
            if (!collationBefore) throw new Error('缺少执行前真实列排序规则事实');
            const fresh = await readColumnCollationTaskFacts(context, snapshot.target, after, collationBefore.facts.references);
            if (fresh.kind !== 'ready') throw new Error('列排序规则后核目录不可用');
            const verified = verifyColumnCollationExecution(collationBefore.facts, fresh.value.facts, collationBefore.physical, fresh.value.physical, preview.plan);
            const columns = await columnCollationTaskViews(views(document, snapshot.refs, after.serverVersion, new Set(), after.encodings), after, fresh.value, context);
            // Promise完成与await恢复之间仍可能取消；发布后核结果前重查原任务，不能撤销已收到的OK。
            context.checkCancelled();
            if (context.managed.signal?.aborted) throw context.managed.signal.reason ?? new Error('列排序规则后核已取消');
            if (context.managed.broken) throw new Error('列排序规则后核的结构连接已断开');
            output.after = { ddlHash: hash(after.source), columns };
            output.definitionVerified = progress.definitionVerified = verified.definitionVerified;
            if (verified.tableIdChanged) output.warnings.push('服务器操作后物理表编号已变化；定义核验不据此判断执行算法。');
            if (!verified.definitionVerified) output.verificationError = 'DDL 已完成，但列排序规则专用后核未通过；请核对最新定义，不要重复执行。' + verified.reasons.slice(0, 8).join('；').slice(0, 2048);
          } else {
            const unreliable = await onUpdateCatalog(context, snapshot.target, document);
            const unreliableRequestedTime = preview.patches.some(patch => patch.kind === 'add' ? unreliable.has(patch.name) : patch.kind === 'alter' && Object.hasOwn(patch.changes, 'onUpdate') && unreliable.has(snapshot.refs.get(patch.columnRef)!));
            let generatedAfter: GeneratedColumnRead | undefined, generatedVerified = true;
            if (preview.generated) {
              const fresh = await readGeneratedColumnFacts(context, snapshot.target, after);
              generatedAfter = fresh.kind === 'ready' ? fresh.value : undefined;
              const expressionPatch = preview.patches.find(patch => patch.kind === 'alter' && patch.changes.generation !== undefined);
              generatedVerified = !!generatedBefore && !!generatedAfter && (expressionPatch?.kind === 'alter' ? verifyGeneratedExpressionCatalog(generatedBefore, generatedAfter, snapshot.refs.get(expressionPatch.columnRef) ?? '') : verifyGeneratedColumnCatalog(generatedBefore, generatedAfter));
            }
            // 后核回调迟到的取消不能把已经收到的OK撤销，也不能发布伪造的已核验成功。
            context.checkCancelled();
            if (context.managed.signal?.aborted || context.managed.broken) throw Error('字段后核连接已中止或断开');
            output.definitionVerified = progress.definitionVerified = after.identity === current.identity && sameTableColumnAutoIncrementMode(after.normalizedMode, legacyMode) && verifyAfter(preview, document, after) && !unreliableRequestedTime && generatedVerified;
            output.after = { ddlHash: hash(after.source), columns: views(document, new Map(preview.plan.finalColumns.map(column => [column.columnRef, column.name])), after.serverVersion, unreliable, after.encodings, generatedAfter) };
            if (generatedBefore && generatedAfter && generatedBefore.physical.tableId !== generatedAfter.physical.tableId) output.warnings.push(preview.patches.some(patch => patch.kind === 'alter' && patch.changes.generation !== undefined) ? '修改生成表达式后物理表编号已变化；定义核验不据此判断执行算法。' : '新增生成列后物理表编号已变化；定义核验不据此判断执行算法。');
            if (document.columns.some(hasUnprovenBinaryDefault)) output.warnings.push('二进制默认值仍以不能证明原始字节的文本显示；DDL 已完成，但这些字段的默认值未核验，不能据此自动重建或重复执行。');
            if (!output.definitionVerified) output.verificationError = 'DDL 已完成，但定义变更及未改属性尚未全部核验一致，请核对最新定义；不要重复执行';
          }
        } catch { output.verificationError = 'DDL 已收到成功响应，但取消、断线或读取失败使后续定义未能核验；不要重复执行'; }
        context.report(); return output;
      } finally {
        // 已尝试发送后结果可能未知；撤销本类在途读取，同时保留原同连接全部结构scope清理。
        if (progress.ddlSubmitted) { this.release(snapshot.target.connectionId); this.cache.release(snapshot.target.connectionId); }
      }
    }, { label: '执行字段变更', columnPatch: progress, executionTarget: snapshot.target });
  }

  /** 专用COPY动作保留原令牌/目标锁/关闭状态机；完整预检不等于外部写入锁或原子CAS。 */
  private async applyEncoding(input: TableColumnApplyInput, preview: EncodingPreview): Promise<TableColumnApplyOutput> {
    const snapshot = preview.snapshot, progress = initialProgress();
    return this.host.run(snapshot.target.connectionId,input.taskId,async context=>{
      progress.phase='rechecking';context.report();
      const current=await readDefinition(context,snapshot.target,true);assertSnapshot(snapshot,current);
      const fresh=await readColumnEncodingFacts(context,snapshot.target,current,indexReferenceNames(preview.encoding.core.indexes));
      if(fresh.kind!=='ready')throw Error(fresh.reason);assertColumnEncodingUnchanged(preview.encoding,fresh.value);
      const expected=buildColumnEncodingPlan(fresh.value,preview.plan.columnRef,preview.plan.next);
      if(evidenceJson(expected)!==evidenceJson(preview.plan))throw Error('列编码计划或事实已变化，未发送DDL');
      await checkColumnEncodingRoundtrip(context,expected);
      await columnTaskQuery(context,`SET SESSION sql_mode = '${expected.executionMode}'`);
      const modes=(await columnTaskQuery<{sqlMode:string}[]>(context,'SELECT @@SESSION.sql_mode AS sqlMode')).rows;
      if(modes.length!==1||typeof modes[0].sqlMode!=='string'||!sameTableColumnAutoIncrementMode(modes[0].sqlMode,expected.executionMode))throw Error('列编码会话未完整保留原模式并启用STRICT_ALL_TABLES/NO_AUTO_VALUE_ON_ZERO，未发送DDL');
      const final=await readDefinition(context,snapshot.target,false);assertSnapshot({...current,originalMode:modes[0].sqlMode,normalizedMode:modes[0].sqlMode},final);
      if(this.snapshots.get(snapshot.id)!==snapshot||preview.expires<=this.now())throw Error('列编码快照已释放或过期，未发送DDL');
      context.checkCancelled();progress.phase='executing';context.report();
      try{
        const result=(await columnTaskQuery<ResultSetHeader>(context,expected.sql,()=>{this.releaseTokens({snapshotId:snapshot.id});progress.ddlSubmitted=true;progress.outcome='unknown';context.report();})).rows;
        if(!result||!Number.isSafeInteger(result.affectedRows)||result.affectedRows<0)throw Error('列编码未收到可确认DDL成功响应，请核对实际结果，不要重放');
        progress.ddlCompleted=true;progress.outcome='succeeded';progress.phase='verifying';context.report();
        const output:TableColumnApplyOutput={ddlSubmitted:true,ddlCompleted:true,definitionVerified:false,warnings:[]};
        if(result.warningStatus!==0){
          output.warnings.push('列编码DDL已完成，但服务器警告状态不是已确认零警告，请人工核对。');
          try{const warnings=(await columnTaskQuery<{Code:number;Message:string}[]>(context,'SHOW WARNINGS LIMIT 20')).rows;if(!Array.isArray(warnings)||warnings.length>20)throw Error('警告目录无效');for(const warning of warnings)if(typeof warning.Message==='string'&&Number.isSafeInteger(warning.Code))output.warnings.push(`服务器警告 ${warning.Code}：${warning.Message.slice(0,1024)}`);}catch{output.warnings.push('原警告读取失败或取消；不要重复执行DDL。');}
        }
        try{
          const after=await readDefinition(context,snapshot.target,false),afterFacts=await readColumnEncodingFacts(context,snapshot.target,after,indexReferenceNames(fresh.value.core.indexes));
          if(afterFacts.kind!=='ready')throw Error(afterFacts.reason);context.checkCancelled();if(context.managed.broken||context.managed.signal?.aborted)throw Error('列编码后核已取消或断开');
          output.definitionVerified=progress.definitionVerified=result.warningStatus===0&&verifyColumnEncodingChange(fresh.value,afterFacts.value,expected);
          output.after={ddlHash:hash(after.source),columns:encodingViews(views(documentOf(after),snapshot.refs,after.serverVersion,new Set(),after.encodings),afterFacts.value)};
          if(!output.definitionVerified)output.verificationError='列编码DDL已完成，但完整定义、目录或原属性未能全部核验；请核对实际结果，不要重放。';
        }catch{output.verificationError='列编码DDL已收到成功响应，但取消、断线或目录失败使后核未完成；不要重放。';}
        context.report();return output;
      }finally{if(progress.ddlSubmitted){this.release(snapshot.target.connectionId);this.cache.release(snapshot.target.connectionId);}}
    },{label:'执行字符列编码转换',columnPatch:progress,executionTarget:snapshot.target});
  }
}
