import { z } from 'zod';
import { buildSqliteTableCreateColumn, buildSqliteTableCreateDefault, sqliteTableCopyBatchLimit, sqliteTableCopyBatchDraftSchema,
  sqliteStructureViewsCopySchema, sqliteTableCopyBatchStatements, sqliteTableCopyDraftSchema, sqliteTableCreateColumnSchema } from './sqliteTableCreate';
import type { SqliteTableCreateDefault } from './sqliteTableCreate';
import { buildSqliteIndexesGroupPlan, sqliteIndexesActionsSchema, type SqliteIndexesAction } from './sqliteIndexes';
import { assertSqliteObjectPlanAcknowledgements, buildSqliteStructureTriggerPlan, sqliteObjectsAcknowledgementsSchema,
  sqliteSynchronizedTriggersSchema, sqliteTriggerBatchAcknowledgements, sqliteTriggerBatchLimit, sqliteTriggerSyncActionsSchema,
  type SqliteObjectsAcknowledgement, type SqliteTriggerBatchItem, type SqliteTriggerSyncAction } from './sqliteObjects';

/** 原生ALTER能力独立限额；目录全量超限即拒绝，不截断影响检查所需的定义。 */
export const sqliteColumnsLimits = { catalogues: 64, previews: 64, catalogueBytes: 64 * 1024 * 1024, previewBytes: 64 * 1024 * 1024, catalogueLifetimeMs: 5 * 60 * 1000, previewLifetimeMs: 5 * 60 * 1000, actions: 128, statements: 128, columns: 1024, relatedObjects: 4096, ddlBytes: 2 * 1024 * 1024 } as const;
const encoder = new TextEncoder(), fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
const unicode = (value: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
const id = z.string().min(1).max(200).refine(value => unicode(value) && !value.includes('\0'));
const name = z.string().min(1).max(512).refine(value => unicode(value) && !value.includes('\0'));
const sqlText = z.string().max(sqliteColumnsLimits.ddlBytes).refine(value => unicode(value) && !value.includes('\0'));
export const sqliteColumnsTargetSchema = z.object({ connectionId: id, database: z.literal('main'), table: name }).strict();
export type SqliteColumnsTarget = z.infer<typeof sqliteColumnsTargetSchema>;
export const sqlitePairedColumnAttributeSchema = z.enum(['declaredType', 'collation', 'default', 'nullable']);

/** 深解析前计实际UTF8预算，拒访问器、循环及稀疏数组，避免先复制巨大目录。 */
function withinBudget(input: unknown): boolean {
  let bytes = 0; const active = new Set<object>();
  const add = (size: number) => (bytes += size) <= sqliteColumnsLimits.ddlBytes;
  const visit = (value: unknown, depth: number): boolean => {
    if (depth > 12) return false;
    if (typeof value === 'string') return value.length <= sqliteColumnsLimits.ddlBytes && add(encoder.encode(JSON.stringify(value)).length);
    if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return add(JSON.stringify(value).length);
    if (!value || typeof value !== 'object' || active.has(value)) return false;
    const array = Array.isArray(value); if (array ? value.length > sqliteColumnsLimits.relatedObjects : ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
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
const budget = z.unknown().superRefine((value, context) => { if (!withinBudget(value)) context.addIssue({ code: 'custom', message: 'SQLite字段合同无效或超过2MiB UTF8预算' }); });
const addColumn = sqliteTableCreateColumnSchema.superRefine((column, context) => {
  if (column.default.kind.startsWith('current-') || column.default.kind === 'text' && column.default.value.includes('\0')) context.addIssue({ code: 'custom', message: 'SQLite原生ADD COLUMN不支持时钟常量或含NUL的表达式默认值；不会替换原值或重建表' });
});
export const sqliteColumnRenameActionSchema = z.object({ kind: z.literal('rename'), name, newName: sqliteTableCreateColumnSchema.shape.name }).strict();
export type SqliteColumnRenameAction = z.infer<typeof sqliteColumnRenameActionSchema>;
export const sqliteColumnsActionsSchema = budget.pipe(z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('add'), column: addColumn }).strict(),
  sqliteColumnRenameActionSchema,
  z.object({ kind: z.literal('drop'), name }).strict(),
  z.object({ kind: z.literal('nullable'), name, nullable: z.boolean() }).strict(),
])).min(1).max(sqliteColumnsLimits.actions).superRefine((actions, context) => {
  // 一个动作可继续引用前步重命名结果；同一原字段的相同动作不能重复领取。
  const seen = new Set<string>();
  for (const action of actions) {
    const key = action.kind + ':' + fold(action.kind === 'add' ? action.column.name : action.name);
    if (seen.has(key) || action.kind === 'rename' && action.name === action.newName) context.addIssue({ code: 'custom', message: 'SQLite字段动作重复或重命名没有变化' }); seen.add(key);
  }
}));
export type SqliteColumnsAction = z.infer<typeof sqliteColumnsActionsSchema>[number];
export const sqliteColumnsInspectSchema = budget.pipe(z.object({ ...sqliteColumnsTargetSchema.shape, taskId: id }).strict());
export const sqliteColumnsInspectionSchema = budget.pipe(z.object({ catalogueId: id, target: sqliteColumnsTargetSchema,
  columns: z.array(z.object({ cid: z.number().int().min(0).max(2147483647), name, declaredType: z.string().max(4096).refine(unicode), notNull: z.boolean(), defaultSql: sqlText.nullable(), primaryKey: z.number().int().min(0).max(sqliteColumnsLimits.columns), hidden: z.number().int().min(0).max(3) }).strict()).min(1).max(sqliteColumnsLimits.columns),
  tableSql: sqlText,
  relatedObjects: z.array(z.object({ type: z.enum(['table', 'index', 'view', 'trigger']), name, table: name, sql: sqlText.nullable() }).strict()).max(sqliteColumnsLimits.relatedObjects),
  strict: z.boolean(), withoutRowid: z.boolean(), capabilities: z.object({ alterNullability: z.boolean() }).strict(), readOnly: z.boolean(), expiresAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (!value.tableSql.trim() || new Set(value.columns.map(column => fold(column.name))).size !== value.columns.length || new Set(value.columns.map(column => column.cid)).size !== value.columns.length || new Set(value.relatedObjects.map(object => object.type + ':' + fold(object.name))).size !== value.relatedObjects.length) context.addIssue({ code: 'custom', message: 'SQLite字段目录名称、编号或定义重复/缺失' });
}));
const columnSelection = z.object({ catalogueId: id, actions: z.union([sqliteColumnsActionsSchema, z.tuple([])]),
  indexActions: sqliteIndexesActionsSchema.optional(), triggerActions: sqliteTriggerSyncActionsSchema.optional() }).strict();
export type SqliteColumnsSelection = z.infer<typeof columnSelection>;
export const sqliteStructureCopySchema = z.union([sqliteTableCopyBatchDraftSchema, sqliteTableCopyDraftSchema, sqliteStructureViewsCopySchema]).refine(
  copy => copy.sourceConnectionId !== undefined, '联合结构同步仅支持跨文件补建');
export type SqliteStructureCopy = z.infer<typeof sqliteStructureCopySchema>;
export function sqliteStructureCopyObjects(copy: SqliteStructureCopy) {
  const tables = 'tables' in copy ? copy.tables.map(table => table.name) : [copy.name];
  const dataTables = 'tables' in copy ? copy.tables.filter(table => (table.mode ?? copy.mode) === 'data').map(table => table.name)
    : copy.mode === 'data' ? [copy.name] : [];
  return { createdTables: tables.length ? tables : undefined,
    createdViews: 'views' in copy ? copy.views.map(view => view.name) : undefined,
    ...(dataTables.length ? { copyCreatedTableData: true as const, createdDataTables: dataTables } : {}) };
}
export function sqliteStructureCopyNames(copy: SqliteStructureCopy): string[] {
  const { createdTables, createdViews } = sqliteStructureCopyObjects(copy);
  return [...(createdTables ?? []), ...(createdViews ?? [])];
}
export function sqliteStructureCopySource(copy: SqliteStructureCopy): string {
  if ('views' in copy) return copy.tables[0]?.source ?? copy.views[0].source;
  return 'tables' in copy ? copy.tables[0].source : copy.source;
}
export const sqliteColumnsPreviewSchema = budget.pipe(columnSelection.extend({
  taskId: id, additional: z.array(columnSelection).min(1).max(sqliteTableCopyBatchLimit - 1).optional(), confirmDrop: z.literal(true).optional(),
  create: sqliteStructureCopySchema.optional(),
}).strict().superRefine((input, context) => {
  const selections = sqliteColumnsSelections(input);
  const actions = selections.flatMap(selection => selection.actions);
  const indexes = selections.reduce((count, selection) => count + (selection.indexActions?.length ?? 0), 0);
  const triggers = selections.flatMap(selection => selection.triggerActions ?? []);
  if (new Set(selections.map(selection => selection.catalogueId)).size !== selections.length ||
    actions.length + indexes + triggerStatements(triggers) > sqliteColumnsLimits.actions ||
    triggers.length > sqliteTriggerBatchLimit || !hasStructureChanges(actions.length, indexes, triggers.length, !!input.create) ||
    input.create && selections.length + sqliteStructureCopyNames(input.create).length > sqliteTableCopyBatchLimit ||
    selections.some(selection => !selection.actions.length && !selection.indexActions && !selection.triggerActions))
    context.addIssue({ code: 'custom', message: 'SQLite字段批次目录重复、缺少动作或超过128项操作' });
  if (!validColumnGroup(actions, !!input.additional, !!input.create || indexes > 0 || triggers.length > 0, input.confirmDrop))
    context.addIssue({ code: 'custom', message: columnGroupError });
}));
function triggerStatements(actions: readonly Pick<SqliteTriggerBatchItem, 'action'>[]): number {
  return actions.reduce((sum, value) => sum + (value.action === 'replace' ? 2 : 1), 0);
}
function hasStructureChanges(columns: number, indexes: number, triggers: number, mixed = false): boolean {
  return columns > 0 || (mixed ? indexes > 0 || triggers > 0 : indexes > 0 && triggers > 0);
}
const columnGroupError = 'SQLite联合字段计划须明确确认删除；重命名需与同步索引、触发器、补建和结构删除分开';
function validColumnGroup(actions: readonly SqliteColumnsAction[], batch: boolean, withObjects: boolean, confirmDrop?: true): boolean {
  const drops = actions.some(action => action.kind === 'drop');
  const renames = actions.some(action => action.kind === 'rename');
  return (!confirmDrop || drops) && (!(batch || withObjects) || !drops || confirmDrop === true) &&
    (!renames || !(withObjects || confirmDrop));
}
const batchTables = z.array(name).min(2).max(sqliteTableCopyBatchLimit)
  .refine(tables => new Set(tables.map(fold)).size === tables.length).optional();
const createdNamesSchema = z.array(name).min(1).max(sqliteTableCopyBatchLimit - 1).optional();
export const sqliteStructureCreatedShape = { createdTables: createdNamesSchema, createdViews: createdNamesSchema,
  createdStatements: z.number().int().min(1).max(sqliteTableCopyBatchStatements).optional(), copyCreatedTableData: z.literal(true).optional(),
  createdDataTables: createdNamesSchema };
const mixedStatements = sqliteColumnsLimits.statements + sqliteTableCopyBatchStatements;
export function validSqliteStructureCreatedScope(target: SqliteColumnsTarget, tables?: readonly string[], createdTables?: readonly string[],
  createdStatements?: number, createdViews?: readonly string[], copyCreatedTableData?: true, createdDataTables?: readonly string[]) {
  const created = [...(createdTables ?? []), ...(createdViews ?? [])];
  const names = [...(tables ?? [target.table]), ...created];
  // 早期的联合补建回执只有复制标记，代表对全部新表复制数据。
  const dataTables = createdDataTables ?? (copyCreatedTableData ? createdTables ?? [] : []);
  return (created.length > 0) === (createdStatements !== undefined) && (!copyCreatedTableData || !!createdTables?.length) &&
    (!createdDataTables || copyCreatedTableData && dataTables.every(table => createdTables?.includes(table)) &&
      new Set(dataTables).size === dataTables.length) &&
    created.length + dataTables.length <= (createdStatements ?? 0) &&
    names.length <= sqliteTableCopyBatchLimit && new Set(names.map(fold)).size === names.length;
}
export function sqliteColumnsConfirmation(target: SqliteColumnsTarget, tables?: readonly string[], confirmDrop?: true, createdTables?: readonly string[]): string {
  return (confirmDrop ? '删除 ' : '') + (tables || createdTables ? 'main' : 'main.' + target.table);
}
const indexCounts = z.object({ added: z.number().int().min(0).max(sqliteColumnsLimits.actions),
  removed: z.number().int().min(0).max(sqliteColumnsLimits.actions) }).strict()
  .refine(value => value.added + value.removed > 0);
function triggerTablesMatch(target: SqliteColumnsTarget, tables: readonly string[] | undefined, triggers: readonly SqliteTriggerBatchItem[]) {
  const names = new Set(tables ?? [target.table]);
  return triggers.every(trigger => names.has(trigger.table));
}
export const sqliteColumnsPreviewOutputSchema = budget.pipe(z.object({
  previewId: id, catalogueId: id, target: sqliteColumnsTargetSchema, tables: batchTables, confirmDrop: z.literal(true).optional(),
  ...sqliteStructureCreatedShape,
  sql: z.array(sqlText.min(1)).min(1).max(mixedStatements), confirmation: z.string().min(1).max(1024),
  added: z.number().int().min(0).max(sqliteColumnsLimits.actions), renamed: z.number().int().min(0).max(sqliteColumnsLimits.actions),
  removed: z.number().int().min(0).max(sqliteColumnsLimits.actions), nullabilityChanged: z.number().int().min(0).max(sqliteColumnsLimits.actions),
  indexes: indexCounts.optional(), triggers: sqliteSynchronizedTriggersSchema.optional(),
  requiredAcknowledgements: sqliteObjectsAcknowledgementsSchema.optional(), expiresAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  const fields = value.added + value.renamed + value.removed + value.nullabilityChanged;
  const indexes = (value.indexes?.added ?? 0) + (value.indexes?.removed ?? 0);
  const triggers = value.triggers ?? [];
  const required = value.triggers && sqliteTriggerBatchAcknowledgements(triggers);
  const created = value.createdTables ?? value.createdViews;
  if (!hasStructureChanges(fields, indexes, triggers.length, !!created) ||
    !validSqliteStructureCreatedScope(value.target, value.tables, value.createdTables, value.createdStatements, value.createdViews,
      value.copyCreatedTableData, value.createdDataTables) ||
    fields + indexes + triggerStatements(triggers) > sqliteColumnsLimits.statements ||
    value.sql.length !== fields + indexes + triggerStatements(triggers) + (value.createdStatements ?? 0) ||
    !triggerTablesMatch(value.target, value.tables, triggers) || JSON.stringify(required) !== JSON.stringify(value.requiredAcknowledgements) ||
    value.confirmation !== sqliteColumnsConfirmation(value.target, value.tables, value.confirmDrop, created) ||
    value.tables && value.tables[0] !== value.target.table || value.confirmDrop && (!value.removed || value.renamed) ||
    (created || indexes || triggers.length) && value.renamed ||
    (value.tables || created || indexes || triggers.length) && value.removed && !value.confirmDrop)
    context.addIssue({ code: 'custom', message: 'SQLite字段预览数量或准确确认目标矛盾' });
}));
export const sqliteColumnsApplySchema = budget.pipe(z.object({ previewId: id, taskId: id, confirmation: z.string().min(1).max(1024),
  acknowledgements: sqliteObjectsAcknowledgementsSchema.optional() }).strict());
export function assertSqliteColumnsAcknowledgements(required?: readonly SqliteObjectsAcknowledgement[], supplied?: readonly SqliteObjectsAcknowledgement[]): void {
  if (required) {
    if (!supplied) throw Error('请完成原SQLite对象预览中的全部风险确认；定义尚未发送');
    assertSqliteObjectPlanAcknowledgements(required, supplied);
  }
  else if (supplied) throw Error('原SQLite预览没有待确认的触发器动作');
}
export const sqliteColumnsReleaseSchema = budget.pipe(z.object({ catalogueId: id.optional(), previewId: id.optional() }).strict().refine(value => !!value.catalogueId || !!value.previewId, '缺少要释放的SQLite字段能力'));
export type SqliteColumnsInspectInput = z.infer<typeof sqliteColumnsInspectSchema>;
export type SqliteColumnsInspectOutput = z.infer<typeof sqliteColumnsInspectionSchema>;
export type SqliteColumnsPreviewInput = z.infer<typeof sqliteColumnsPreviewSchema>;
export function sqliteColumnsSelections({ catalogueId, actions, indexActions, triggerActions, additional }: SqliteColumnsSelection & {
  additional?: SqliteColumnsSelection[];
}): SqliteColumnsSelection[] { return [{ catalogueId, actions, ...(indexActions ? { indexActions } : {}), ...(triggerActions ? { triggerActions } : {}) }, ...(additional ?? [])]; }
export type SqliteColumnsPreviewOutput = z.infer<typeof sqliteColumnsPreviewOutputSchema>;
export type SqliteColumnsApplyInput = z.infer<typeof sqliteColumnsApplySchema>;
export type SqliteColumnsReleaseInput = z.infer<typeof sqliteColumnsReleaseSchema>;
export const sqliteColumnsFactSchema = z.object({ operationId: id, target: sqliteColumnsTargetSchema, tables: batchTables, indexes: indexCounts.optional(),
  ...sqliteStructureCreatedShape,
  triggers: sqliteSynchronizedTriggersSchema.optional(), phase: z.enum(['not-sent', 'writing', 'commit-pending', 'committed', 'rolled-back', 'unknown']), requestedStatements: z.number().int().min(1).max(mixedStatements), completedStatements: z.number().int().min(0).max(mixedStatements), commitMayHaveBeenSent: z.boolean(), commitAcknowledged: z.boolean(), rollbackAcknowledged: z.boolean() }).strict().superRefine((fact, context) => {
  const triggers = fact.triggers ?? [], indexStatements = (fact.indexes?.added ?? 0) + (fact.indexes?.removed ?? 0);
  const existing = fact.requestedStatements - (fact.createdStatements ?? 0);
  const fields = existing - indexStatements - triggerStatements(triggers);
  if (fields < 0 || existing > sqliteColumnsLimits.statements || !hasStructureChanges(fields, indexStatements, triggers.length, !!(fact.createdTables || fact.createdViews)) ||
    !validSqliteStructureCreatedScope(fact.target, fact.tables, fact.createdTables, fact.createdStatements, fact.createdViews,
      fact.copyCreatedTableData, fact.createdDataTables) ||
    !triggerTablesMatch(fact.target, fact.tables, triggers) ||
    fact.tables && (fact.tables[0] !== fact.target.table || fact.tables.length > fact.requestedStatements) || fact.completedStatements > fact.requestedStatements || fact.commitAcknowledged !== (fact.phase === 'committed') || fact.rollbackAcknowledged !== (fact.phase === 'rolled-back') || fact.commitAcknowledged && !fact.commitMayHaveBeenSent || ['commit-pending', 'committed'].includes(fact.phase) && (!fact.commitMayHaveBeenSent || fact.completedStatements !== fact.requestedStatements) || ['not-sent', 'writing'].includes(fact.phase) && fact.commitMayHaveBeenSent || fact.phase === 'not-sent' && fact.completedStatements !== 0) context.addIssue({ code: 'custom', message: 'SQLite字段事务阶段、数量或确认事实矛盾' });
});
export type SqliteColumnsFact = z.infer<typeof sqliteColumnsFactSchema>;
/** 持久化COMMIT前失败后的真实rollbackACK可收束maySent；已确认终态及计数不能倒退。 */
export function assertSqliteColumnsFactTransition(previous: SqliteColumnsFact, next: SqliteColumnsFact): void {
  const before = sqliteColumnsFactSchema.parse(previous), after = sqliteColumnsFactSchema.parse(next);
  const phases: Record<SqliteColumnsFact['phase'], readonly SqliteColumnsFact['phase'][]> = { 'not-sent': ['not-sent', 'writing', 'rolled-back', 'unknown'], writing: ['writing', 'commit-pending', 'rolled-back', 'unknown'], 'commit-pending': ['commit-pending', 'committed', 'rolled-back', 'unknown'], committed: ['committed'], 'rolled-back': ['rolled-back'], unknown: ['unknown', 'committed', 'rolled-back'] };
  if (before.operationId !== after.operationId || JSON.stringify(before.target) !== JSON.stringify(after.target) || JSON.stringify(before.tables) !== JSON.stringify(after.tables) ||
    JSON.stringify(before.createdTables) !== JSON.stringify(after.createdTables) || JSON.stringify(before.createdViews) !== JSON.stringify(after.createdViews) ||
    before.createdStatements !== after.createdStatements || before.copyCreatedTableData !== after.copyCreatedTableData ||
    JSON.stringify(before.createdDataTables) !== JSON.stringify(after.createdDataTables) ||
    JSON.stringify(before.indexes) !== JSON.stringify(after.indexes) || JSON.stringify(before.triggers) !== JSON.stringify(after.triggers) || before.requestedStatements !== after.requestedStatements || after.completedStatements < before.completedStatements || before.commitMayHaveBeenSent && !after.commitMayHaveBeenSent && !after.rollbackAcknowledged || !phases[before.phase].includes(after.phase)) throw Error('SQLite字段事务事实身份变化或倒退');
}
export const sqliteColumnsOutcomeSchema = budget.pipe(z.object({ operationId: id, target: sqliteColumnsTargetSchema, outcome: z.enum(['committed', 'rolled-back', 'not-sent', 'unknown']), fact: sqliteColumnsFactSchema, message: z.string().min(1).max(4096).refine(unicode), definitionVerified: z.boolean().optional(), cleanupWarning: z.boolean().optional() }).strict().superRefine((value, context) => { if (value.operationId !== value.fact.operationId || JSON.stringify(value.target) !== JSON.stringify(value.fact.target) || value.outcome !== value.fact.phase || value.definitionVerified && value.outcome !== 'committed') context.addIssue({ code: 'custom', message: 'SQLite字段结果与原操作或确认事实矛盾' }); }));
export type SqliteColumnsOutcome = z.infer<typeof sqliteColumnsOutcomeSchema>;

const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
/** 原默认值构造器单一复用；后验目录不能另拼一套数值或文本规则。 */
export function sqliteColumnsDefaultSql(value: SqliteTableCreateDefault): string | undefined { return buildSqliteTableCreateDefault(value); }
/** 每个动作恰好一条原生ALTER；目录、版本及约束由原运行时在独立事务内复核。 */
export function buildSqliteColumnsPlan(rawTarget: SqliteColumnsTarget, rawActions: readonly SqliteColumnsAction[]): { sql: string[] } {
  const target = sqliteColumnsTargetSchema.parse(rawTarget), actions = sqliteColumnsActionsSchema.parse(rawActions), prefix = 'ALTER TABLE main.' + quote(target.table), sql = actions.map(action => {
    switch (action.kind) {
      case 'add': return prefix + ' ADD COLUMN ' + buildSqliteTableCreateColumn(action.column);
      case 'rename': return prefix + ' RENAME COLUMN ' + quote(action.name) + ' TO ' + quote(action.newName);
      case 'drop': return prefix + ' DROP COLUMN ' + quote(action.name);
      case 'nullable': return prefix + ' ALTER COLUMN ' + quote(action.name) + (action.nullable ? ' DROP NOT NULL' : ' SET NOT NULL');
    }
  });
  if (sql.reduce((sum, value) => sum + encoder.encode(value).length, 0) > sqliteColumnsLimits.ddlBytes) throw Error('SQLite字段DDL超过2MiB预算');
  return { sql };
}

/** 先移除依赖对象，再修改字段。创建索引后安装触发器，后续编译读取最终目录。 */
export function buildSqliteColumnsGroupPlan(selections: readonly { target: SqliteColumnsTarget; actions: readonly SqliteColumnsAction[];
  indexActions?: readonly SqliteIndexesAction[]; triggerActions?: readonly SqliteTriggerSyncAction[] }[], confirmDrop?: true, createdTables?: readonly string[]) {
  if (!selections.length || selections.length > sqliteTableCopyBatchLimit) throw Error('SQLite字段批次表数量超出范围');
  const names = selections.map(selection => selection.target.table), actions = selections.flatMap(selection => selection.actions);
  if (!validSqliteStructureCreatedScope(selections[0].target, names, createdTables, createdTables?.length) ||
    selections.some(selection => selection.target.connectionId !== selections[0].target.connectionId))
    throw Error('SQLite字段批次必须使用同一目标连接上的不同表');
  const indexed = selections.flatMap(selection => {
    if (!selection.indexActions) return [];
    const indexes = sqliteIndexesActionsSchema.parse(selection.indexActions);
    return [{ target: selection.target, actions: [
      ...indexes.filter(action => action.kind === 'drop'), ...indexes.filter(action => action.kind === 'create'),
    ] }];
  });
  const triggerPlan = buildSqliteStructureTriggerPlan(selections);
  if (!hasStructureChanges(actions.length, indexed.length, triggerPlan?.triggers.length ?? 0, !!createdTables) ||
    selections.some(entry => !entry.actions.length && !entry.indexActions?.length && !entry.triggerActions?.length) ||
    !validColumnGroup(actions, selections.length > 1, !!createdTables || indexed.length > 0 || !!triggerPlan, confirmDrop))
    throw Error(columnGroupError);
  const columns = selections.flatMap(selection => selection.actions.length ? buildSqliteColumnsPlan(selection.target, selection.actions).sql : []);
  const indexes = indexed.length ? buildSqliteIndexesGroupPlan(indexed) : undefined;
  const storedTriggers = triggerPlan?.stored ?? [];
  const sql = [...(triggerPlan?.dropSql ?? []), ...(indexes?.sql.slice(0, indexes.removed) ?? []), ...columns,
    ...(indexes?.sql.slice(indexes.removed) ?? []), ...storedTriggers.map(trigger => trigger.sql)];
  if (sql.length > sqliteColumnsLimits.statements || sql.reduce((sum, value) => sum + encoder.encode(value).length, 0) > sqliteColumnsLimits.ddlBytes)
    throw Error('SQLite字段批次超过128条DDL或2MiB预算');
  return { sql, tables: names.length > 1 ? names : undefined, added: actions.filter(action => action.kind === 'add').length,
    renamed: actions.filter(action => action.kind === 'rename').length, removed: actions.filter(action => action.kind === 'drop').length,
    nullabilityChanged: actions.filter(action => action.kind === 'nullable').length,
    ...(indexes ? { indexes: { added: indexes.added, removed: indexes.removed },
      removedIndexes: indexes.plans.flatMap(plan => plan.removed),
      storedIndexes: indexes.plans.flatMap((plan, index) => plan.storedSql.map(item => ({ ...item, table: indexed[index].target.table }))) } : {}),
    ...(triggerPlan ? { triggers: triggerPlan.triggers, requiredAcknowledgements: triggerPlan.requiredAcknowledgements, storedTriggers } : {}) };
}
export const sqliteColumnsMessages = { stale: 'SQLite原字段目录、连接或预览已失效，请重新检查；不会自动重放。', readonly: 'SQLite连接为只读，不能修改字段。', unknown: 'SQLite字段事务结果未知，请核对原表，禁止重复提交。', notSent: 'SQLite字段修改尚未发送，原草稿保留。', running: '正在修改SQLite字段；任务概要不保存字段名、默认值、SQL或路径。', committed: 'SQLite字段事务已确认提交。', rolledBack: 'SQLite字段事务已确认整批回滚，草稿保留，未自动重试。',
  combinedCommitted: 'SQLite字段与索引事务已确认提交。',
  structureCommitted: 'SQLite结构同步事务已确认提交。',
  triggerRollback: 'SQLite触发器定义或引用无法通过原生校验，原整批结构变更已确认回滚。',
  combinedConstraint: 'SQLite字段或索引约束拒绝本批修改，原整批事务已确认回滚。',
} as const;
