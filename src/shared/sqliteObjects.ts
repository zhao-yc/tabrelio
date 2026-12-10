import { z } from 'zod';
import { scanSqliteStatementPositions, sqliteLeadingKeyword } from './sqliteStatementScanner';
import { sqliteTableCopyBatchLimit } from './sqliteTableCreate';

/** 视图和触发器定义只在原会话短期保存；完整目录超限不截断。 */
export const sqliteObjectsLimits = { catalogues: 64, previews: 64, catalogueBytes: 64 * 1024 * 1024, previewBytes: 64 * 1024 * 1024, catalogueLifetimeMs: 5 * 60 * 1000, previewLifetimeMs: 5 * 60 * 1000, statements: 4098, attachedTriggers: 4096, relatedObjects: 4096, eligibleRelations: 4096, ddlBytes: 2 * 1024 * 1024 } as const;
export const sqliteViewColumnNameLimit = 512;
export const sqliteViewColumnLimit = 1024;
export const sqliteTriggerBatchLimit = 32;
export const sqliteViewBatchLimit = 16;
const encoder = new TextEncoder(), fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
const unicode = (value: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
const id = z.string().min(1).max(200).refine(value => unicode(value) && !value.includes('\0'));
const name = z.string().min(1).max(sqliteViewColumnNameLimit).refine(value => unicode(value) && !value.includes('\0'));
const sqlText = z.string().max(sqliteObjectsLimits.ddlBytes).refine(value => unicode(value) && !value.includes('\0'));
export const sqliteObjectsKindSchema = z.enum(['view', 'trigger']);
export type SqliteObjectsKind = z.infer<typeof sqliteObjectsKindSchema>;
export const sqliteObjectsActionSchema = z.enum(['create', 'replace', 'drop']);
export type SqliteObjectsAction = z.infer<typeof sqliteObjectsActionSchema>;
export const sqliteObjectsTargetSchema = z.object({ connectionId: id, database: z.literal('main'), kind: sqliteObjectsKindSchema, name: name.refine(value => !/^sqlite_/i.test(value), 'SQLite系统对象不能管理定义') }).strict();
export type SqliteObjectsTarget = z.infer<typeof sqliteObjectsTargetSchema>;
export const sqliteViewQueryInspectSchema = sqliteObjectsTargetSchema.omit({ kind: true }).extend({
  sql: sqlText.min(1),
  mode: z.enum(['rows', 'explain']),
}).strict();
export const sqliteViewSampleRows = 100;
export type SqliteViewQueryInspectInput = z.infer<typeof sqliteViewQueryInspectSchema>;
export const sqliteObjectsAcknowledgementSchema = z.enum(['definition-effects', 'native-validation', 'dependent-objects', 'attached-view-triggers', 'drop-object']);
export type SqliteObjectsAcknowledgement = z.infer<typeof sqliteObjectsAcknowledgementSchema>;
export const sqliteObjectsAcknowledgementsSchema = z.array(sqliteObjectsAcknowledgementSchema).min(1).max(5)
  .refine(value => new Set(value).size === value.length, 'SQLite对象风险确认不能重复');
const acknowledgements = sqliteObjectsAcknowledgementsSchema;
const attachedTriggerSchema = z.object({ name, sql: sqlText.min(1) }).strict();
const viewColumns = z.array(name).min(1).max(sqliteViewColumnLimit).refine(names => new Set(names.map(fold)).size === names.length);

/** 深解析前计实际UTF8预算，拒访问器、循环及稀疏数组，避免先复制巨大目录。 */
function withinBudget(input: unknown): boolean {
  let bytes = 0; const active = new Set<object>();
  const add = (size: number) => (bytes += size) <= sqliteObjectsLimits.ddlBytes;
  const visit = (value: unknown, depth: number): boolean => {
    if (depth > 12) return false;
    if (typeof value === 'string') return value.length <= sqliteObjectsLimits.ddlBytes && add(encoder.encode(JSON.stringify(value)).length);
    if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return add(JSON.stringify(value).length);
    if (!value || typeof value !== 'object' || active.has(value)) return false;
    const array = Array.isArray(value); if (array ? value.length > Math.max(sqliteObjectsLimits.relatedObjects, sqliteObjectsLimits.statements) : ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
    active.add(value);
    try {
      if (!add(2)) return false; let count = 0; const keys = Reflect.ownKeys(value);
      if (array && keys.length !== value.length + 1) return false;
      for (const key of keys) {
        if (array && key === 'length') continue;
        const item = Object.getOwnPropertyDescriptor(value, key); if (typeof key !== 'string' || !item || !item.enumerable || !('value' in item)) return false;
        if (array && !/^(?:0|[1-9][0-9]*)$/.test(key)) return false;
        if (item.value === undefined && !array) continue;
        if (count++ && !add(1) || !array && !add(encoder.encode(JSON.stringify(key)).length + 1) || !visit(item.value, depth + 1)) return false;
      }
      return true;
    } finally { active.delete(value); }
  };
  try { return visit(input, 0); } catch { return false; }
}
const budget = z.unknown().superRefine((value, context) => { if (!withinBudget(value)) context.addIssue({ code: 'custom', message: 'SQLite对象定义合同无效或超过2MiB UTF8预算' }); });
export const sqliteObjectsInspectSchema = budget.pipe(z.object({ ...sqliteObjectsTargetSchema.shape, action: sqliteObjectsActionSchema, taskId: id,
  expectedTriggerTable: name.optional(),
  readViewColumns: z.enum(['required', 'if-valid']).optional(), expectedViewColumns: viewColumns.optional(),
}).strict().refine(value => value.expectedTriggerTable === undefined || value.kind === 'trigger', '只允许触发器绑定准确目标表')
  .refine(value => !value.readViewColumns || value.kind === 'view' && value.action === 'replace', '只允许读取已有视图的原生输出列')
  .refine(value => !value.expectedViewColumns || value.kind === 'view' && value.action !== 'drop', '只允许核对创建或替换后的视图输出列'));
export const sqliteObjectsInspectionSchema = budget.pipe(z.object({ catalogueId: id, target: sqliteObjectsTargetSchema, action: sqliteObjectsActionSchema, exists: z.boolean(), sourceSql: sqlText.nullable(),
  relatedObjects: z.array(z.object({ type: z.enum(['table', 'index', 'view', 'trigger']), name, table: name, sql: sqlText.nullable() }).strict()).max(sqliteObjectsLimits.relatedObjects),
  attachedTriggers: z.array(attachedTriggerSchema).max(sqliteObjectsLimits.attachedTriggers),
  eligibleRelations: z.array(z.object({ name, kind: z.enum(['table', 'view']) }).strict()).max(sqliteObjectsLimits.eligibleRelations),
  expectedTriggerTable: name.optional(),
  viewColumns: viewColumns.optional(), expectedViewColumns: viewColumns.optional(),
  readOnly: z.boolean(), expiresAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (value.exists !== (value.action !== 'create') || value.exists !== (value.sourceSql !== null) || value.sourceSql !== null && !value.sourceSql.trim() || (value.target.kind !== 'view' || !value.exists) && value.attachedTriggers.length > 0 || new Set(value.attachedTriggers.map(trigger => fold(trigger.name))).size !== value.attachedTriggers.length || new Set(value.relatedObjects.map(object => object.type + ':' + fold(object.name))).size !== value.relatedObjects.length || new Set(value.eligibleRelations.map(relation => fold(relation.name))).size !== value.eligibleRelations.length) context.addIssue({ code: 'custom', message: 'SQLite对象目录的动作、原定义或关联对象重复/缺失' });
  if (value.expectedTriggerTable !== undefined && (value.target.kind !== 'trigger' || !value.eligibleRelations.some(relation => relation.kind === 'table' && relation.name === value.expectedTriggerTable))) context.addIssue({ code: 'custom', message: 'SQLite触发器目录缺少准确ON目标表' });
  if (value.viewColumns && (value.target.kind !== 'view' || !value.exists) || value.expectedViewColumns && (value.target.kind !== 'view' || value.action === 'drop')) context.addIssue({ code: 'custom', message: 'SQLite视图输出列与对象用途不匹配' });
}));
const objectSelection = z.object({ catalogueId: id, sql: sqlText.min(1).optional() }).strict();
type ObjectSelection = z.infer<typeof objectSelection>;
export function sqliteObjectsSelections({ catalogueId, sql, additional }: ObjectSelection & { additional?: ObjectSelection[] }): ObjectSelection[] {
  return [{ catalogueId, sql }, ...(additional ?? [])];
}
export const sqliteObjectsPreviewSchema = budget.pipe(objectSelection.extend({ taskId: id,
  additional: z.array(objectSelection).min(1).max(sqliteTriggerBatchLimit - 1).optional(),
}).strict().refine(input => new Set(sqliteObjectsSelections(input).map(selection => selection.catalogueId)).size === (input.additional?.length ?? 0) + 1,
  'SQLite批量对象目录不能重复'));
export const sqliteSynchronizedTriggersSchema = z.array(z.object({ name: sqliteObjectsTargetSchema.shape.name, table: name, action: sqliteObjectsActionSchema }).strict())
  .min(1).max(sqliteTriggerBatchLimit).refine(items => new Set(items.map(item => fold(item.name))).size === items.length &&
    new Set(items.map(item => fold(item.table))).size <= sqliteTableCopyBatchLimit, 'SQLite批量触发器名称重复或目标表数量超限');
const triggerChanges = sqliteSynchronizedTriggersSchema.refine(value => value.length >= 2);
const viewNames = z.array(sqliteObjectsTargetSchema.shape.name).min(2).max(sqliteViewBatchLimit)
  .refine(items => new Set(items.map(fold)).size === items.length, 'SQLite批量视图名称不能重复');
const viewReplacementsSchema = z.array(z.object({
  name: sqliteObjectsTargetSchema.shape.name,
  attachedTriggerCount: z.number().int().min(0).max(sqliteObjectsLimits.attachedTriggers),
}).strict()).min(1).max(sqliteViewBatchLimit);
export type SqliteViewReplacement = z.infer<typeof viewReplacementsSchema>[number];
export type SqliteTriggerBatchItem = z.infer<typeof triggerChanges>[number];
export const sqliteTriggerSyncActionsSchema = z.array(z.object({ name: sqliteObjectsTargetSchema.shape.name,
  action: sqliteObjectsActionSchema, sql: sqlText.min(1).optional() }).strict().refine(value =>
  value.action === 'drop' ? value.sql === undefined : value.sql !== undefined, 'SQLite触发器动作与定义不一致'))
  .min(1).max(sqliteTriggerBatchLimit);
export type SqliteTriggerSyncAction = z.infer<typeof sqliteTriggerSyncActionsSchema>[number];

function validTriggerBatch(target: SqliteObjectsTarget, action: SqliteObjectsAction, triggers: SqliteTriggerBatchItem[], statements: number): boolean {
  return target.kind === 'trigger' && target.name === triggers[0]?.name && action === triggers[0]?.action &&
    statements === triggers.reduce((count, trigger) => count + (trigger.action === 'replace' ? 2 : 1), 0);
}
function viewTriggerCount(replacements: readonly SqliteViewReplacement[]): number {
  return replacements.reduce((count, item) => count + item.attachedTriggerCount, 0);
}

function validViewBatch(target: SqliteObjectsTarget, action: SqliteObjectsAction, views: readonly string[],
  replacements: readonly SqliteViewReplacement[], statements: number): boolean {
  const replaced = new Set(replacements.map(item => item.name));
  const matching = views.filter(name => replaced.has(name));
  return target.kind === 'view' && target.name === views[0] && action === (replaced.has(target.name) ? 'replace' : 'create') &&
    matching.length === replacements.length && matching.every((name, index) => name === replacements[index].name) &&
    viewTriggerCount(replacements) <= sqliteObjectsLimits.attachedTriggers &&
    statements === views.length + replacements.length + viewTriggerCount(replacements);
}
export function sqliteTriggerBatchAcknowledgements(triggers: readonly SqliteTriggerBatchItem[]): SqliteObjectsAcknowledgement[] {
  const all = new Set(triggers.flatMap(trigger => expectedAcknowledgements('trigger', trigger.action, 0)));
  return sqliteObjectsAcknowledgementSchema.options.filter(item => all.has(item));
}
export function sqliteObjectsConfirmation(target: SqliteObjectsTarget, triggers?: readonly SqliteTriggerBatchItem[], views?: readonly string[]): string {
  return triggers || views ? 'main' : 'main.' + target.name;
}

export const sqliteObjectsPreviewOutputSchema = budget.pipe(z.object({ previewId: id, catalogueId: id, target: sqliteObjectsTargetSchema, action: sqliteObjectsActionSchema, triggers: triggerChanges.optional(), views: viewNames.optional(), viewReplacements: viewReplacementsSchema.optional(), attachedTriggerCount: z.number().int().min(0).max(sqliteObjectsLimits.attachedTriggers), sql: z.array(sqlText.min(1)).min(1).max(sqliteObjectsLimits.statements), confirmation: z.string().min(1).max(1024), requiredAcknowledgements: acknowledgements, expiresAt: z.string().datetime() }).strict().superRefine((value, context) => {
  const replacements = value.viewReplacements ?? [];
  const invalidAttached = value.views ? value.attachedTriggerCount !== viewTriggerCount(replacements) :
    (value.target.kind !== 'view' || value.action === 'create') && value.attachedTriggerCount > 0;
  const required = value.views ? expectedAcknowledgements('view', replacements.length ? 'replace' : 'create', value.attachedTriggerCount) :
    value.triggers ? sqliteTriggerBatchAcknowledgements(value.triggers) : expectedAcknowledgements(value.target.kind, value.action, value.attachedTriggerCount);
  const expected = value.action === 'replace' ? 2 + (value.target.kind === 'view' ? value.attachedTriggerCount : 0) : 1;
  const validStatements = value.views ? !value.triggers && validViewBatch(value.target, value.action, value.views, replacements, value.sql.length) :
    !value.viewReplacements && (value.triggers ? validTriggerBatch(value.target, value.action, value.triggers, value.sql.length) : value.sql.length === expected);
  if (invalidAttached || value.confirmation !== sqliteObjectsConfirmation(value.target, value.triggers, value.views) || !validStatements ||
    JSON.stringify(value.requiredAcknowledgements) !== JSON.stringify(required)) context.addIssue({ code: 'custom', message: 'SQLite对象预览用途、准确目标、语句数或风险确认矛盾' });
}));
export const sqliteObjectsApplySchema = budget.pipe(z.object({ previewId: id, taskId: id, confirmation: z.string().min(1).max(1024), acknowledgements }).strict());
export const sqliteObjectsReleaseSchema = budget.pipe(z.object({ catalogueId: id.optional(), previewId: id.optional() }).strict().refine(value => !!value.catalogueId || !!value.previewId, '缺少要释放的SQLite对象能力'));
export type SqliteObjectsInspectInput = z.infer<typeof sqliteObjectsInspectSchema>;
export type SqliteObjectsInspectOutput = z.infer<typeof sqliteObjectsInspectionSchema>;
export type SqliteObjectsPreviewInput = z.infer<typeof sqliteObjectsPreviewSchema>;
export type SqliteObjectsPreviewOutput = z.infer<typeof sqliteObjectsPreviewOutputSchema>;
export type SqliteObjectsApplyInput = z.infer<typeof sqliteObjectsApplySchema>;
export type SqliteObjectsReleaseInput = z.infer<typeof sqliteObjectsReleaseSchema>;
export const sqliteObjectsFactSchema = z.object({ operationId: id, target: sqliteObjectsTargetSchema, action: sqliteObjectsActionSchema, triggers: triggerChanges.optional(), views: viewNames.optional(), viewReplacements: viewReplacementsSchema.optional(), phase: z.enum(['not-sent', 'writing', 'commit-pending', 'committed', 'rolled-back', 'unknown']), requestedStatements: z.number().int().min(1).max(sqliteObjectsLimits.statements), completedStatements: z.number().int().min(0).max(sqliteObjectsLimits.statements), commitMayHaveBeenSent: z.boolean(), commitAcknowledged: z.boolean(), rollbackAcknowledged: z.boolean() }).strict().superRefine((fact, context) => {
  const validStatements = fact.views ? !fact.triggers && validViewBatch(fact.target, fact.action, fact.views, fact.viewReplacements ?? [], fact.requestedStatements) :
    !fact.viewReplacements && (fact.triggers ? validTriggerBatch(fact.target, fact.action, fact.triggers, fact.requestedStatements) :
      fact.action !== 'replace' ? fact.requestedStatements === 1 : fact.target.kind === 'trigger' ? fact.requestedStatements === 2 : fact.requestedStatements >= 2);
  if (fact.completedStatements > fact.requestedStatements || !validStatements || fact.commitAcknowledged !== (fact.phase === 'committed') || fact.rollbackAcknowledged !== (fact.phase === 'rolled-back') || fact.commitAcknowledged && !fact.commitMayHaveBeenSent || ['commit-pending', 'committed'].includes(fact.phase) && (!fact.commitMayHaveBeenSent || fact.completedStatements !== fact.requestedStatements) || ['not-sent', 'writing'].includes(fact.phase) && fact.commitMayHaveBeenSent || fact.phase === 'not-sent' && fact.completedStatements !== 0) context.addIssue({ code: 'custom', message: 'SQLite对象事务阶段、动作、数量或确认事实矛盾' });
});
export type SqliteObjectsFact = z.infer<typeof sqliteObjectsFactSchema>;
/** 原目标、用途和语句计数不可偷换；只有真实ACK可收束原操作终态。 */
export function assertSqliteObjectsFactTransition(previous: SqliteObjectsFact, next: SqliteObjectsFact): void {
  const before = sqliteObjectsFactSchema.parse(previous), after = sqliteObjectsFactSchema.parse(next);
  const phases: Record<SqliteObjectsFact['phase'], readonly SqliteObjectsFact['phase'][]> = { 'not-sent': ['not-sent', 'writing', 'rolled-back', 'unknown'], writing: ['writing', 'commit-pending', 'rolled-back', 'unknown'], 'commit-pending': ['commit-pending', 'committed', 'rolled-back', 'unknown'], committed: ['committed'], 'rolled-back': ['rolled-back'], unknown: ['unknown', 'committed', 'rolled-back'] };
  if (before.operationId !== after.operationId || JSON.stringify(before.target) !== JSON.stringify(after.target) || before.action !== after.action ||
    JSON.stringify(before.triggers) !== JSON.stringify(after.triggers) || JSON.stringify(before.views) !== JSON.stringify(after.views) ||
    JSON.stringify(before.viewReplacements) !== JSON.stringify(after.viewReplacements) ||
    before.requestedStatements !== after.requestedStatements || after.completedStatements < before.completedStatements || before.commitMayHaveBeenSent && !after.commitMayHaveBeenSent && !after.rollbackAcknowledged || !phases[before.phase].includes(after.phase)) throw Error('SQLite对象事务事实身份、用途变化或阶段倒退');
}
export const sqliteObjectsOutcomeSchema = budget.pipe(z.object({ operationId: id, target: sqliteObjectsTargetSchema, action: sqliteObjectsActionSchema, outcome: z.enum(['committed', 'rolled-back', 'not-sent', 'unknown']), fact: sqliteObjectsFactSchema, message: z.string().min(1).max(4096).refine(unicode), definitionVerified: z.boolean().optional(), cleanupWarning: z.boolean().optional() }).strict().superRefine((value, context) => { if (value.operationId !== value.fact.operationId || JSON.stringify(value.target) !== JSON.stringify(value.fact.target) || value.action !== value.fact.action || value.outcome !== value.fact.phase || value.definitionVerified && value.outcome !== 'committed') context.addIssue({ code: 'custom', message: 'SQLite对象结果与原用途或确认事实矛盾' }); }));
export type SqliteObjectsOutcome = z.infer<typeof sqliteObjectsOutcomeSchema>;

interface HeaderToken { value: string; quoted: boolean; start: number; end: number; }
/** 只读有界CREATE头，理解原生注释和引用名称；不扫描ON/END，也不假装验证SQL正文。 */
function sqliteObjectsCreatePrefix(raw: string) {
  const sql = sqlText.min(1).parse(raw); let offset = 0;
  /** 单向跳过空白及原生非嵌套注释；块注释按SQLite规则可延伸至输入结尾。 */
  function skip(): void {
    while (offset < sql.length) {
      if (/[\t\n\v\f\r \uFEFF]/.test(sql[offset])) { offset++; continue; }
      if (sql.startsWith('--', offset)) { const end = sql.indexOf('\n', offset + 2); offset = end < 0 ? sql.length : end + 1; continue; }
      if (sql.startsWith('/*', offset)) { const end = sql.indexOf('*/', offset + 2); offset = end < 0 ? sql.length : end + 2; continue; }
      break;
    }
  }
  /** 只读前缀必要token；正文中的ON、END及字符串不参与对象身份判定。 */
  function token(): HeaderToken {
    skip(); if (offset >= sql.length) throw Error('SQLite CREATE头不完整');
    const start = offset, first = sql[offset++];
    if (first === '"' || first === "'" || first === '\x60' || first === '[') {
      const close = first === '[' ? ']' : first; let value = '';
      while (offset < sql.length) { const character = sql[offset++]; if (character === close) { if (first !== '[' && sql[offset] === close) { value += close; offset++; continue; } return { value, quoted: true, start, end: offset }; } value += character; if (value.length > 512) throw Error('SQLite CREATE头名称超过512字符'); }
      throw Error('SQLite CREATE头包含未结束引用名');
    }
    if (first === '.') throw Error('SQLite CREATE头缺少限定名称');
    if (!/[A-Za-z_\u0080-\uffff]/.test(first)) throw Error('SQLite CREATE头中的对象名称或关键字无效');
    while (offset < sql.length && /[A-Za-z0-9_$\u0080-\uffff]/.test(sql[offset])) { offset++; if (offset - start > 512) throw Error('SQLite CREATE头名称超过512字符'); } return { value: sql.slice(start, offset), quoted: false, start, end: offset };
  }
  const create = token(), kindToken = token();
  if (create.quoted || fold(create.value) !== 'create' || kindToken.quoted || !['view', 'trigger'].includes(fold(kindToken.value))) throw Error('只支持main中的单条CREATE VIEW或CREATE TRIGGER；TEMP、IF NOT EXISTS与EXPLAIN不受支持');
  const kind = fold(kindToken.value) as SqliteObjectsKind, firstName = token(); if (!firstName.quoted && fold(firstName.value) === 'if') throw Error('SQLite对象定义不接受IF NOT EXISTS');
  // 对象名后的正文由native prepare/authorizer确认；这里只读取可能存在的schema点号。
  let nameToken = firstName;
  skip(); if (sql[offset] === '.') { offset++; if (fold(firstName.value) !== 'main') throw Error('SQLite对象定义只允许main schema'); nameToken = token(); }
  const parsed = sqliteObjectsTargetSchema.parse({ connectionId: 'header-only', database: 'main', kind, name: nameToken.value });
  const target = { kind, database: 'main' as const, name: parsed.name };
  return { target, sql, token, nameStart: firstName.start, nameEnd: nameToken.end, offset: () => offset, take(character: string) {
    skip();
    if (sql[offset] !== character) return false;
    offset++;
    return true;
  } };
}

export function parseSqliteObjectsCreateHeader(raw: string): { kind: SqliteObjectsKind; database: 'main'; name: string } {
  return sqliteObjectsCreatePrefix(raw).target;
}

function triggerPrefix(raw: string) {
  const prefix = sqliteObjectsCreatePrefix(raw);
  const { token, take, target } = prefix;
  const key = (value: HeaderToken, keyword: string) => !value.quoted && fold(value.value) === keyword;
  if (target.kind !== 'trigger') throw Error('SQLite 触发器定义缺少 CREATE TRIGGER');
  let event = token();
  if (key(event, 'before') || key(event, 'after')) event = token();
  else if (key(event, 'instead')) {
    if (!key(token(), 'of')) throw Error('SQLite 触发器时机无效');
    event = token();
  }
  const eventName = fold(event.value);
  if (event.quoted || eventName !== 'insert' && eventName !== 'update' && eventName !== 'delete') throw Error('SQLite 触发器事件无效');
  const columns: string[] = [];
  let on = token();
  if (eventName === 'update' && key(on, 'of')) {
    do {
      if (columns.length >= sqliteViewColumnLimit) throw Error('SQLite 触发器引用字段超过预算');
      columns.push(token().value);
    } while (take(','));
    on = token();
  }
  if (!key(on, 'on')) throw Error('SQLite 触发器缺少 ON 关系');
  const first = token();
  let table = first;
  if (take('.')) {
    if (fold(first.value) !== 'main') throw Error('SQLite 触发器关系必须属于 main');
    table = token();
  }
  return { ...prefix, event: eventName, columns, table: name.parse(table.value), tableStart: first.start, tableEnd: table.end };
}

export function parseSqliteTriggerBinding(raw: string) {
  const { target, table, event, columns } = triggerPrefix(raw);
  return { name: target.name, table, event, columns };
}

/** 规范化目录回读中的名称和 ON 表拼写，正文仍按原文核对。 */
export function sqliteSynchronizedTriggerDefinition(sql: string, name: string, table: string): string {
  return bindSqliteTriggerDefinition(sql, { name, table }, { name, table }).trimEnd().replace(/;$/, '');
}

/** 仅替换触发器名称和 ON 表名。WHEN 和 BEGIN/END 正文继续由目标原生解析。 */
export function bindSqliteTriggerDefinition(raw: string, from: { name: string; table: string }, to: { name: string; table: string }) {
  const value = triggerPrefix(raw);
  if (value.target.name !== from.name || fold(value.table) !== fold(from.table)) throw Error('SQLite 触发器头与来源目录不一致');
  const destination = sqliteObjectsTargetSchema.shape.name.parse(to.name);
  const sql = 'CREATE TRIGGER ' + quote(destination) + raw.slice(value.nameEnd, value.tableStart) + quote(name.parse(to.table)) + raw.slice(value.tableEnd);
  if (encoder.encode(sql).length > sqliteObjectsLimits.ddlBytes) throw Error('SQLite 触发器定义超过 2 MiB');
  return sql;
}

/** 从准确命名的 CREATE VIEW 提取单条查询及显式列名；正文仍由 SQLite 原生解析。 */
function sqliteViewDraftParts(raw: string, expectedName: string) {
  const { target, sql, token, nameStart, nameEnd, offset, take } = sqliteObjectsCreatePrefix(raw);
  if (target.kind !== 'view' || target.name !== expectedName) throw Error('SQLite 视图定义须与当前对象准确同名');
  const aliases: HeaderToken[] = [];
  let list: { start: number; end: number } | undefined;
  if (take('(')) {
    const start = offset() - 1;
    do {
      if (aliases.length >= sqliteViewColumnLimit) throw Error('SQLite 视图显式列清单超过 1024 列');
      aliases.push(token());
    } while (take(','));
    if (!take(')')) throw Error('SQLite 视图列清单不完整');
    list = { start, end: offset() };
  }
  const as = token();
  if (as.quoted || fold(as.value) !== 'as') throw Error('SQLite 视图定义缺少 AS 查询');
  let end: number | undefined;
  scanSqliteStatementPositions(sql, (_start, last) => {
    if (end !== undefined) throw Error('SQLite 视图预览只接受一条 CREATE VIEW 定义');
    end = last;
  });
  const queryStart = offset();
  const query = sql.slice(queryStart, end);
  if (!['SELECT', 'WITH', 'VALUES'].includes(sqliteLeadingKeyword(query) ?? ''))
    throw Error('SQLite 视图预览需要 SELECT、WITH 或 VALUES 查询');
  return { query, queryStart, aliases, list, nameStart, nameEnd };
}

export function sqliteViewDraftQuery(raw: string, expectedName: string): { query: string; columns: string[] } {
  const { query, aliases } = sqliteViewDraftParts(raw, expectedName);
  return { query, columns: aliases.map(alias => alias.value) };
}

const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
/** 保留列清单及未替换的原文，跨文件传输可精确改写同批依赖。 */
export function bindSqliteViewDefinition(sql: string, sourceName: string, targetName: string, rewrite?: (query: string) => string): string {
  sqliteObjectsTargetSchema.shape.name.parse(targetName);
  const { nameStart, nameEnd, queryStart, query } = sqliteViewDraftParts(sql, sourceName);
  const next = sql.slice(0, nameStart) + 'main.' + quote(targetName) + (rewrite ?
    sql.slice(nameEnd, queryStart) + rewrite(query) + sql.slice(queryStart + query.length) : sql.slice(nameEnd));
  if (encoder.encode(next).length > sqliteObjectsLimits.ddlBytes) throw Error('SQLite 视图定义超过 2 MiB');
  if (rewrite) sqliteViewDraftParts(next, targetName);
  return next;
}

export function copySqliteViewDefinition(sql: string, sourceName: string, targetName: string): string {
  if (fold(sourceName) === fold(targetName)) throw Error('SQLite 新视图须使用不同的名称');
  return bindSqliteViewDefinition(sql, sourceName, targetName);
}

/** 仅替换同名视图的显式列清单，保留查询、标识符拼写和相同位置的列间注释。 */
export function changeSqliteViewDraftColumns(sql: string, expectedName: string, names: readonly string[]): string {
  const { aliases, list, nameEnd } = sqliteViewDraftParts(sql, expectedName);
  if (names.length > sqliteViewColumnLimit) throw Error('SQLite 视图显式列清单超过 1024 列');
  const used = new Set<string>();
  for (const [index, value] of names.entries()) {
    if (!name.safeParse(value).success) throw Error(`第 ${index + 1} 个列名须为 1～${sqliteViewColumnNameLimit} 个有效字符。`);
    const key = fold(value);
    if (used.has(key)) throw Error(`输出列名重复：${value}`);
    used.add(key);
  }
  let next: string;
  if (aliases.length === names.length) {
    const parts: string[] = [];
    let offset = 0;
    for (const [index, alias] of aliases.entries()) {
      if (alias.value === names[index]) continue;
      parts.push(sql.slice(offset, alias.start), quote(names[index]));
      offset = alias.end;
    }
    parts.push(sql.slice(offset));
    next = parts.join('');
  } else {
    const start = list?.start ?? nameEnd;
    const replacement = names.length ? (list ? '' : ' ') + '(' + names.map(quote).join(', ') + ')' : ' ';
    next = sql.slice(0, start) + replacement + sql.slice(list?.end ?? start);
  }
  if (encoder.encode(next).length > sqliteObjectsLimits.ddlBytes) throw Error('SQLite 视图定义超过 2 MiB');
  return next;
}

/** schema细化只推导固定项，不对已dirty字段重复parse并向safeParse外抛错。 */
function expectedAcknowledgements(kind: SqliteObjectsKind, action: SqliteObjectsAction, attachedTriggerCount: number): SqliteObjectsAcknowledgement[] {
  return ['definition-effects', ...(action !== 'drop' ? ['native-validation'] as const : []), ...(action !== 'create' ? ['dependent-objects'] as const : []), ...(action !== 'create' && kind === 'view' && attachedTriggerCount > 0 ? ['attached-view-triggers'] as const : []), ...(action === 'drop' ? ['drop-object'] as const : [])];
}
/** 风险确认由用途和原view附属触发器数量固定推导，不接受renderer删减。 */
export function getSqliteObjectsAcknowledgements(rawTarget: SqliteObjectsTarget, rawAction: SqliteObjectsAction, attachedTriggerCount = 0): SqliteObjectsAcknowledgement[] {
  const target = sqliteObjectsTargetSchema.parse(rawTarget), action = sqliteObjectsActionSchema.parse(rawAction); z.number().int().min(0).max(sqliteObjectsLimits.attachedTriggers).parse(attachedTriggerCount);
  if ((target.kind !== 'view' || action === 'create') && attachedTriggerCount) throw Error('只有view可以带附属触发器');
  return expectedAcknowledgements(target.kind, action, attachedTriggerCount);
}
/** 勾选顺序可变，但必须包含原预览的全部、唯一、已知确认项。 */
export function assertSqliteObjectsAcknowledgements(target: SqliteObjectsTarget, action: SqliteObjectsAction, attachedTriggerCount: number, raw: readonly SqliteObjectsAcknowledgement[]): void {
  const required = getSqliteObjectsAcknowledgements(target, action, attachedTriggerCount);
  assertSqliteObjectPlanAcknowledgements(required, raw);
}
export function assertSqliteObjectPlanAcknowledgements(required: readonly SqliteObjectsAcknowledgement[], raw: readonly SqliteObjectsAcknowledgement[]): void {
  const supplied = acknowledgements.parse(raw);
  if (supplied.length !== required.length || required.some(value => !supplied.includes(value))) throw Error('请完成原SQLite对象预览中的全部风险确认；定义尚未发送');
}
/** CREATE原文保持逐字节；VIEW替换显式重建原触发器，正文仅在apply由native解析和原生授权核验。 */
export function buildSqliteObjectsPlan(rawTarget: SqliteObjectsTarget, rawAction: SqliteObjectsAction, rawSql?: string, rawAttached: readonly { name: string; sql: string }[] = []): { sql: string[]; requiredAcknowledgements: SqliteObjectsAcknowledgement[]; attachedTriggerCount: number } {
  budget.parse({ target: rawTarget, action: rawAction, sql: rawSql, attachedTriggers: rawAttached });
  const target = sqliteObjectsTargetSchema.parse(rawTarget), action = sqliteObjectsActionSchema.parse(rawAction), attached = z.array(attachedTriggerSchema).max(sqliteObjectsLimits.attachedTriggers).parse(rawAttached);
  if ((target.kind !== 'view' || action === 'create') && attached.length || new Set(attached.map(value => fold(value.name))).size !== attached.length) throw Error('SQLite原附属触发器数量或身份矛盾');
  const drop = 'DROP ' + target.kind.toUpperCase() + ' main.' + quote(target.name), requiredAcknowledgements = getSqliteObjectsAcknowledgements(target, action, attached.length);
  if (action === 'drop') { if (rawSql !== undefined) throw Error('SQLite删除对象不能携带额外SQL'); return { sql: [drop], requiredAcknowledgements, attachedTriggerCount: attached.length }; }
  const sql = sqlText.min(1).parse(rawSql), header = parseSqliteObjectsCreateHeader(sql);
  if (header.kind !== target.kind || header.name !== target.name) throw Error('SQLite CREATE头与原对象种类或准确名称不一致');
  if (action === 'replace') for (const trigger of attached) { const header = parseSqliteObjectsCreateHeader(trigger.sql); if (header.kind !== 'trigger' || header.name !== trigger.name) throw Error('SQLite原view附属触发器头与目录身份不一致'); }
  return { sql: action === 'create' ? [sql] : [drop, sql, ...attached.map(value => value.sql)], requiredAcknowledgements, attachedTriggerCount: attached.length };
}

/** 批次由准确拥有的触发器目录组成。每个名称在同一 SQLite 文件只允许操作一次。 */
export function buildSqliteTriggerBatchPlan(changes: readonly { target: SqliteObjectsTarget; action: SqliteObjectsAction; expectedTriggerTable?: string; sql?: string }[], allowSingle = false) {
  const triggers = (allowSingle ? sqliteSynchronizedTriggersSchema : triggerChanges)
    .parse(changes.map(({ target, action, expectedTriggerTable }) => ({ name: target.name, table: expectedTriggerTable, action })));
  if (changes.some(change => change.target.kind !== 'trigger' || change.target.connectionId !== changes[0].target.connectionId))
    throw Error('SQLite触发器批次必须绑定同一目标连接上的普通表');
  const sql = changes.flatMap((change, position) => {
    const plan = buildSqliteObjectsPlan(change.target, change.action, change.sql);
    if (change.sql && fold(parseSqliteTriggerBinding(change.sql).table) !== fold(triggers[position].table))
      throw Error('SQLite 触发器 ON 表与已比较的目标表不一致');
    return plan.sql;
  });
  if (encoder.encode(JSON.stringify(sql)).length > sqliteObjectsLimits.ddlBytes) throw Error('SQLite批量触发器DDL超过2MiB预算');
  return { triggers, sql, requiredAcknowledgements: sqliteTriggerBatchAcknowledgements(triggers), attachedTriggerCount: 0 };
}

/** 表结构联合计划先卸载所有选中的旧触发器，最终字段及索引就位后再安装。 */
export function buildSqliteStructureTriggerPlan(selections: readonly {
  target: { connectionId: string; database: 'main'; table: string };
  triggerActions?: readonly SqliteTriggerSyncAction[];
}[]) {
  const changes = selections.flatMap(({ target, triggerActions }) => triggerActions ?
    sqliteTriggerSyncActionsSchema.parse(triggerActions).map(({ name, action, sql }) => ({
      target: { connectionId: target.connectionId, database: target.database, kind: 'trigger' as const, name },
      expectedTriggerTable: target.table, action, sql,
    })) : []);
  if (!changes.length) return undefined;
  const plan = buildSqliteTriggerBatchPlan(changes, true);
  const dropSql: string[] = [], stored: { name: string; table: string; sql: string }[] = [];
  let position = 0;
  for (const { action, name, table } of plan.triggers) {
    if (action !== 'create') dropSql.push(plan.sql[position++]);
    if (action !== 'drop') stored.push({ name, table, sql: plan.sql[position++] });
  }
  return { triggers: plan.triggers, requiredAcknowledgements: plan.requiredAcknowledgements, dropSql, stored };
}

/** 先核对原触发器名称和所属普通表，防止跨表删除及覆盖已有名称。 */
export function assertSqliteStructureTriggerOwners(triggers: readonly SqliteTriggerBatchItem[],
  objects: readonly { type: string; name: string; table: string; sql: string | null }[]) {
  const originals = new Map(objects.filter(object => object.type === 'trigger').map(object => [fold(object.name), object]));
  for (const trigger of triggers) {
    const original = originals.get(fold(trigger.name));
    if (trigger.action === 'create' ? original !== undefined : !original?.sql || original.name !== trigger.name || fold(original.table) !== fold(trigger.table))
      throw Error('SQLite触发器的原名称或所属表与联合预览不一致');
  }
}

type ViewBatchSelection = {
  target: SqliteObjectsTarget; action: SqliteObjectsAction; expectedViewColumns?: readonly string[];
  attachedTriggers?: readonly { name: string }[];
};

/** Main 和执行进程用同一份批次描述核对准确动作、附属触发器计数及风险确认。 */
export function describeSqliteViewBatch(changes: readonly ViewBatchSelection[]) {
  const views = viewNames.parse(changes.map(change => change.target.name));
  const first = changes[0];
  const replacements: SqliteViewReplacement[] = [];
  for (const change of changes) {
    const attachedTriggerCount = change.attachedTriggers?.length ?? 0;
    if (change.target.kind !== 'view' || change.target.connectionId !== first.target.connectionId ||
      !change.expectedViewColumns?.length || change.action === 'drop' || change.action === 'create' && attachedTriggerCount)
      throw Error('SQLite视图批次必须在同一连接补建或替换，且需核对来源输出列');
    if (change.action === 'replace') replacements.push({ name: change.target.name, attachedTriggerCount });
  }
  const attachedTriggerCount = viewTriggerCount(replacements);
  if (views.length + replacements.length + attachedTriggerCount > sqliteObjectsLimits.statements ||
    attachedTriggerCount > sqliteObjectsLimits.attachedTriggers) throw Error('SQLite批量视图语句数量超限');
  return { views, viewReplacements: replacements.length ? replacements : undefined, attachedTriggerCount,
    requiredAcknowledgements: expectedAcknowledgements('view', replacements.length ? 'replace' : 'create', attachedTriggerCount) };
}

/** 先安装视图定义，最后恢复各视图的旧触发器，避免在中间状态解析依赖。 */
export function buildSqliteObjectsBatchPlan(changes: readonly (ViewBatchSelection & {
  expectedTriggerTable?: string; sql?: string; attachedTriggers?: readonly { name: string; sql: string }[];
})[]): ReturnType<typeof buildSqliteObjectsPlan> & {
  triggers?: SqliteTriggerBatchItem[]; views?: string[]; viewReplacements?: SqliteViewReplacement[];
} {
  if (changes[0]?.target.kind !== 'view') return buildSqliteTriggerBatchPlan(changes);
  const batch = describeSqliteViewBatch(changes);
  const definitions: string[] = [], restored: string[] = [];
  for (const change of changes) {
    const plan = buildSqliteObjectsPlan(change.target, change.action, change.sql, change.attachedTriggers);
    const definitionCount = change.action === 'replace' ? 2 : 1;
    definitions.push(...plan.sql.slice(0, definitionCount));
    restored.push(...plan.sql.slice(definitionCount));
  }
  const sql = [...definitions, ...restored];
  if (encoder.encode(JSON.stringify(sql)).length > sqliteObjectsLimits.ddlBytes) throw Error('SQLite批量视图DDL超过2MiB预算');
  return { ...batch, sql };
}
export const sqliteObjectsMessages = { stale: 'SQLite原对象目录、连接或预览已失效，请重新检查；不会自动重放。', readonly: 'SQLite连接为只读，不能创建、修改或删除视图及触发器。', unknown: 'SQLite对象事务结果未知，请核对原对象和依赖，禁止重复提交。', notSent: 'SQLite对象定义尚未发送，原草稿保留。', running: '正在修改SQLite对象；任务概要不保存SQL、关联定义或路径。', committed: 'SQLite对象事务已确认提交；请核对保留依赖，不代表所有引用均有效。', rolledBack: 'SQLite对象事务已确认整批回滚，草稿保留，未自动重试。', invalid: '请先保存并授权准确main的SQLite文件连接及对象用途。', busyTarget: '同一SQLite文件的表页存在未提交数据、布局草稿或运行任务，请先处理。' } as const;
