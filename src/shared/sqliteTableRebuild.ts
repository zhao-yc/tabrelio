import { z } from 'zod';
import { sqliteColumnRenameActionSchema, sqliteColumnsConfirmation, sqliteStructureCopyNames, sqliteStructureCopySchema,
  sqliteStructureCreatedShape, validSqliteStructureCreatedScope } from './sqliteColumns';
import { sqliteTableCopyBatchLimit, sqliteTableCreateDefaultSchema, sqliteTableCreateColumnSchema } from './sqliteTableCreate';
import { sqliteTableForeignKeyEditsSchema, sqliteTableForeignKeyLimits } from './sqliteTableForeignKeys';
import { sqliteTablePrimaryKeyEditSchema } from './sqliteTablePrimaryKey';
import { sqliteTableUniqueEditsSchema, sqliteTableUniqueLimits } from './sqliteTableUnique';
import { sqliteTableCheckEditsSchema, sqliteTableCheckLimits } from './sqliteTableChecks';
import { sqliteIndexesActionsSchema, sqliteIndexesLimits } from './sqliteIndexes';
import { sqliteObjectsAcknowledgementsSchema, sqliteSynchronizedTriggersSchema,
  sqliteTriggerBatchAcknowledgements, sqliteTriggerBatchLimit, sqliteTriggerSyncActionsSchema } from './sqliteObjects';


/** 独立重建能力独立限额；目录全量超限即拒绝，不截断影响检查所需的定义。 */
export const sqliteTableRebuildLimits = { catalogues: 64, previews: 64, catalogueBytes: 64 * 1024 * 1024, previewBytes: 64 * 1024 * 1024, catalogueLifetimeMs: 5 * 60 * 1000, previewLifetimeMs: 5 * 60 * 1000, changes: 128, statements: 8192, columns: 1024, relatedObjects: 4096, ddlBytes: 2 * 1024 * 1024 } as const;
const encoder = new TextEncoder(), fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
const unicode = (value: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
const id = z.string().min(1).max(200).refine(value => unicode(value) && !value.includes('\0'));
const name = z.string().min(1).max(512).refine(value => unicode(value) && !value.includes('\0'));
const sqlText = z.string().max(sqliteTableRebuildLimits.ddlBytes).refine(value => unicode(value) && !value.includes('\0'));
export const sqliteTableRebuildTargetSchema = z.object({ connectionId: id, database: z.literal('main'), table: name }).strict();
export type SqliteTableRebuildTarget = z.infer<typeof sqliteTableRebuildTargetSchema>;

/** 深解析前计实际UTF8预算，拒访问器、循环及稀疏数组，避免先复制巨大目录。 */
function withinBudget(input: unknown): boolean {
  let bytes = 0; const active = new Set<object>();
  const add = (size: number) => (bytes += size) <= sqliteTableRebuildLimits.ddlBytes;
  const visit = (value: unknown, depth: number): boolean => {
    if (depth > 12) return false;
    if (typeof value === 'string') return value.length <= sqliteTableRebuildLimits.ddlBytes && add(encoder.encode(JSON.stringify(value)).length);
    if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return add(JSON.stringify(value).length);
    if (!value || typeof value !== 'object' || active.has(value)) return false;
    const array = Array.isArray(value); if (array ? Object.getPrototypeOf(value) !== Array.prototype || value.length > sqliteTableRebuildLimits.statements : ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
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
const budget = z.unknown().superRefine((value, context) => { if (!withinBudget(value)) context.addIssue({ code: 'custom', message: 'SQLite表重建合同无效或超过2MiB UTF8预算' }); });
const generatedExpressionBytes = 64 * 1024;
export const sqliteTableRebuildGenerationSchema = z.object({ storage: z.enum(['virtual', 'stored']),
  expression: z.string().min(1).max(generatedExpressionBytes).refine(value =>
    unicode(value) && !value.includes('\0') && encoder.encode(value).length <= generatedExpressionBytes) }).strict();
export type SqliteTableRebuildGeneration = z.infer<typeof sqliteTableRebuildGenerationSchema>;
const generatedChange = sqliteTableCreateColumnSchema.pick({ nullable: true, collation: true }).extend({
  declaredType: z.union([z.literal(''), sqliteTableCreateColumnSchema.shape.declaredType]),
  generation: sqliteTableRebuildGenerationSchema,
}).strict();
/** 生成列转普通列时必须携带完整普通声明，避免沿用目标生成列的隐藏属性或默认值。 */
export const sqliteTableRebuildOrdinarySchema = sqliteTableCreateColumnSchema.pick({ nullable: true, default: true, collation: true }).extend({
  declaredType: z.union([z.literal(''), sqliteTableCreateColumnSchema.shape.declaredType]),
}).strict();
export type SqliteTableRebuildOrdinary = z.infer<typeof sqliteTableRebuildOrdinarySchema>;
/** 普通字段只接受受控声明补丁，生成列变更必须携带完整定义。 */
const edit = z.object({
  column: name,
  declaredType: z.union([z.literal(''), sqliteTableCreateColumnSchema.shape.declaredType]).optional(),
  default: sqliteTableCreateDefaultSchema.optional(),
  notNull: z.boolean().optional(),
  collation: sqliteTableCreateColumnSchema.shape.collation,
  generation: generatedChange.optional(),
  ordinary: sqliteTableRebuildOrdinarySchema.optional(),
}).strict().superRefine((change, context) => {
  const partial = change.declaredType !== undefined || change.default !== undefined || change.notNull !== undefined || change.collation !== undefined;
  if (!partial && !change.generation && !change.ordinary) context.addIssue({ code: 'custom', message: 'SQLite重建补丁缺少字段变更' });
  if ((change.generation || change.ordinary) && (partial || change.generation && change.ordinary))
    context.addIssue({ code: 'custom', message: '字段转换补丁须独立提供完整定义' });
});
const edits = z.array(edit).max(sqliteTableRebuildLimits.changes).superRefine((changes, context) => {
  if (new Set(changes.map(change => fold(change.column))).size !== changes.length) context.addIssue({ code: 'custom', message: 'SQLite重建补丁字段不能重复' });
});
/** 旧字段补丁入口仍要求非空；实际重排的组合入口才能使用空补丁。 */
export const sqliteTableRebuildChangesSchema = budget.pipe(edits.refine(changes => changes.length > 0, 'SQLite重建补丁不能为空'));
export const sqliteTableRebuildEditsSchema = budget.pipe(edits);
export const sqliteTableRebuildGeneratedAdditionSchema = sqliteTableCreateColumnSchema.pick({ name: true, nullable: true, collation: true }).extend({
  declaredType: z.union([z.literal(''), sqliteTableCreateColumnSchema.shape.declaredType]),
  generation: sqliteTableRebuildGenerationSchema,
}).strict();
export type SqliteTableRebuildGeneratedAddition = z.infer<typeof sqliteTableRebuildGeneratedAdditionSchema>;
const rebuildAddition = z.union([sqliteTableCreateColumnSchema, sqliteTableRebuildGeneratedAdditionSchema]);
export type SqliteTableRebuildAddition = z.infer<typeof rebuildAddition>;
export const sqliteTableRebuildAdditionHidden = (column: SqliteTableRebuildAddition): 0 | 2 | 3 =>
  'generation' in column ? column.generation.storage === 'stored' ? 3 : 2 : 0;
export const sqliteTableRebuildAdditionsSchema = budget.pipe(z.array(rebuildAddition).min(1).max(sqliteTableRebuildLimits.changes)
  .refine(columns => new Set(columns.map(column => fold(column.name))).size === columns.length, 'SQLite重建新增字段不能重复'));
export const sqliteTableRebuildDropColumnsSchema = budget.pipe(z.array(name).min(1).max(sqliteTableRebuildLimits.changes)
  .refine(columns => new Set(columns.map(fold)).size === columns.length, 'SQLite重建删除字段不能重复'));
export const sqliteTableRebuildColumnOrderSchema = budget.pipe(z.array(name).min(1).max(sqliteTableRebuildLimits.columns).superRefine((order, context) => { if (new Set(order.map(fold)).size !== order.length) context.addIssue({ code: 'custom', message: 'SQLite列顺序不能重复' }); }));
const rebuildFields = z.object({ catalogueId: id, changes: sqliteTableRebuildEditsSchema,
  additions: sqliteTableRebuildAdditionsSchema.optional(), dropColumns: sqliteTableRebuildDropColumnsSchema.optional(),
  columnRenames: z.array(sqliteColumnRenameActionSchema).min(1).max(sqliteTableRebuildLimits.changes).optional(),
  columnOrder: sqliteTableRebuildColumnOrderSchema.optional(),
  indexActions: sqliteIndexesActionsSchema.optional(),
  triggerActions: sqliteTriggerSyncActionsSchema.optional(),
  foreignKeyEdits: sqliteTableForeignKeyEditsSchema.optional(), primaryKeyEdit: sqliteTablePrimaryKeyEditSchema.optional(),
  uniqueEdits: sqliteTableUniqueEditsSchema.optional(), checkEdits: sqliteTableCheckEditsSchema.optional(),
}).strict();
const needsRebuild = (value: z.infer<typeof rebuildFields>) => Boolean(value.changes.length || value.additions || value.columnOrder ||
  value.foreignKeyEdits || value.primaryKeyEdit || value.uniqueEdits || value.checkEdits);
const additionalTables = z.array(rebuildFields.refine(value => needsRebuild(value) ||
  value.columnRenames !== undefined || value.dropColumns !== undefined || value.indexActions !== undefined || value.triggerActions !== undefined, 'SQLite重建必须选中结构差异'))
  .min(1).max(sqliteTableCopyBatchLimit - 1);
const removedColumns = z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional();
const rebuildTables = z.array(name).min(2).max(sqliteTableCopyBatchLimit)
  .refine(tables => new Set(tables.map(fold)).size === tables.length, 'SQLite重建目标表不能重复');
export type SqliteTableRebuildChange = z.infer<typeof sqliteTableRebuildChangesSchema>[number];
/** 必须完整准确列出原字段（含生成列）；同序不是一次实际修改，也不接受大小写猜测替换。 */
export function copySqliteTableRebuildColumnOrder(raw: unknown, source: readonly string[]): string[] {
  return resolveSqliteTableRebuildColumnOrder(raw, source, []);
}

/** 旧请求只重排原字段。包含新增列的请求可准确给出重建后的完整顺序。 */
export function resolveSqliteTableRebuildColumnOrder(raw: unknown, source: readonly string[], additions: readonly string[]): string[] {
  const order = sqliteTableRebuildColumnOrderSchema.parse(raw), originalOnly = order.length === source.length;
  const expected = originalOnly ? source : [...source, ...additions], names = new Set(expected);
  if (order.length !== expected.length || names.size !== expected.length || order.some(name => !names.has(name)) || order.every((name, index) => name === expected[index]))
    throw Error('SQLite列顺序必须是全部原字段或重建后字段的准确不同排列');
  return originalOnly ? [...order, ...additions] : order;
}
const rows = z.string().regex(/^(?:0|[1-9][0-9]{0,18})$/).refine(value => { try { return /^(?:0|[1-9][0-9]{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n; } catch { return false; } }, 'SQLite行数超过有符号64位范围');
const signed = z.string().regex(/^(?:0|-?[1-9][0-9]{0,18})$/).refine(value => { try { const number = BigInt(value); return /^(?:0|-?[1-9][0-9]{0,18})$/.test(value) && number >= -9223372036854775808n && number <= 9223372036854775807n; } catch { return false; } });
export const sqliteTableRebuildInspectSchema = budget.pipe(z.object({ ...sqliteTableRebuildTargetSchema.shape, taskId: id }).strict());
export const sqliteTableRebuildInspectionSchema = budget.pipe(z.object({ catalogueId: id, target: sqliteTableRebuildTargetSchema,
  columns: z.array(z.object({ cid: z.number().int().min(0).max(2147483647), name, declaredType: z.string().max(4096).refine(unicode), notNull: z.boolean(), defaultSql: sqlText.nullable(), primaryKey: z.number().int().min(0).max(sqliteTableRebuildLimits.columns), hidden: z.number().int().min(0).max(3) }).strict()).min(1).max(sqliteTableRebuildLimits.columns),
  tableSql: sqlText,
  relatedObjects: z.array(z.object({ type: z.enum(['table', 'index', 'view', 'trigger']), name, table: name, sql: sqlText.nullable() }).strict()).max(sqliteTableRebuildLimits.relatedObjects),
  strict: z.boolean(), withoutRowid: z.boolean(), rowIdentity: z.discriminatedUnion('kind', [z.object({ kind: z.literal('rowid'), source: name }).strict(), z.object({ kind: z.literal('primary-key'), columns: z.array(name).min(1).max(sqliteTableRebuildLimits.columns) }).strict()]), sequence: z.object({ present: z.boolean(), value: signed.optional() }).strict().refine(value => value.present === (value.value !== undefined), 'SQLite序列存在性与准确值矛盾').optional(), readOnly: z.boolean(), expiresAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (value.withoutRowid !== (value.rowIdentity.kind === 'primary-key') || value.rowIdentity.kind === 'primary-key' && (new Set(value.rowIdentity.columns.map(fold)).size !== value.rowIdentity.columns.length || JSON.stringify(value.rowIdentity.columns) !== JSON.stringify(value.columns.filter(column => column.primaryKey > 0).sort((a, b) => a.primaryKey - b.primaryKey).map(column => column.name)))) context.addIssue({ code: 'custom', message: 'SQLite行身份与真实主键目录矛盾' });
  if (!value.tableSql.trim() || new Set(value.columns.map(column => fold(column.name))).size !== value.columns.length || new Set(value.columns.map(column => column.cid)).size !== value.columns.length || new Set(value.relatedObjects.map(object => object.type + ':' + fold(object.name))).size !== value.relatedObjects.length) context.addIssue({ code: 'custom', message: 'SQLite表重建目录名称、编号或定义重复/缺失' });
}));
export const sqliteTableRebuildPreviewSchema = budget.pipe(z.object({ ...rebuildFields.shape,
  additional: additionalTables.optional(), create: sqliteStructureCopySchema.optional(), taskId: id,
}).strict().superRefine((value, context) => {
  const selections = [value, ...(value.additional ?? [])];
  const dropped = selections.reduce((total, table) => total + (table.dropColumns?.length ?? 0), 0);
  const count = selections.reduce((total, table) => total + table.changes.length + (table.additions?.length ?? 0) + (table.columnRenames?.length ?? 0), dropped);
  const indexCount = selections.reduce((total, table) => total + (table.indexActions?.length ?? 0), 0);
  const triggerCount = selections.reduce((total, table) => total + (table.triggerActions?.length ?? 0), 0);
  const checkCount = selections.reduce((total, table) => total + (table.checkEdits?.length ?? 0), 0);
  const uniqueCount = selections.reduce((total, table) => total + (table.uniqueEdits?.length ?? 0), 0);
  const foreignCount = selections.reduce((total, table) => total + (table.foreignKeyEdits?.length ?? 0), 0);
  if (count > sqliteTableRebuildLimits.changes || indexCount > sqliteIndexesLimits.statements || triggerCount > sqliteTriggerBatchLimit ||
    checkCount > sqliteTableCheckLimits.edits || uniqueCount > sqliteTableUniqueLimits.edits || foreignCount > sqliteTableForeignKeyLimits.edits ||
    !needsRebuild(value) || value.create && selections.length + sqliteStructureCopyNames(value.create).length > sqliteTableCopyBatchLimit ||
    new Set(selections.map(table => table.catalogueId)).size !== selections.length)
    context.addIssue({ code: 'custom', message: 'SQLite重建字段选择、目标目录或批次数量无效' });
  if (selections.some(table => table.columnRenames) && (value.create || dropped || indexCount || triggerCount || checkCount || uniqueCount || foreignCount ||
    selections.some(table => table.columnOrder || table.primaryKeyEdit)))
    context.addIssue({ code: 'custom', message: 'SQLite改名与字段属性可同批同步，调整顺序及其它结构操作需单独预览' });
}));
export const sqliteTableRebuildPreviewOutputSchema = budget.pipe(z.object({ previewId: id, catalogueId: id, target: sqliteTableRebuildTargetSchema, tables: rebuildTables.optional(),
  removedColumns,
  renamedColumns: z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional(),
  ...sqliteStructureCreatedShape,
  triggers: sqliteSynchronizedTriggersSchema.optional(), requiredAcknowledgements: sqliteObjectsAcknowledgementsSchema.optional(),
  changedCollations: z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional(),
  indexes: z.object({ added: z.number().int().min(0).max(sqliteIndexesLimits.statements), removed: z.number().int().min(0).max(sqliteIndexesLimits.statements) }).strict().optional(), sql: z.array(sqlText.min(1)).min(1).max(sqliteTableRebuildLimits.statements), confirmation: z.string().min(1).max(1024), changedTypes: z.number().int().min(0).max(sqliteTableRebuildLimits.changes), changedDefaults: z.number().int().min(0).max(sqliteTableRebuildLimits.changes), changedGenerated: z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional(), addedColumns: z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional(), changedNotNull: z.number().int().min(1).max(sqliteTableRebuildLimits.changes).optional(), changedOrder: z.literal(true).optional(), changedPrimaryKey: z.literal(true).optional(), changedUniques: z.number().int().min(1).max(sqliteTableUniqueLimits.edits).optional(), changedChecks: z.number().int().min(1).max(sqliteTableCheckLimits.edits).optional(), changedForeignKeys: z.number().int().min(1).max(sqliteTableForeignKeyLimits.edits).optional(), warnings: z.array(z.string().min(1).max(4096).refine(unicode)).max(128), expiresAt: z.string().datetime() }).strict().superRefine((value, context) => {
  if (JSON.stringify(value.requiredAcknowledgements) !== JSON.stringify(value.triggers && sqliteTriggerBatchAcknowledgements(value.triggers)) ||
    value.triggers?.some(trigger => !(value.tables ?? [value.target.table]).includes(trigger.table)))
    context.addIssue({ code: 'custom', message: 'SQLite重建触发器所属表或风险确认与预览矛盾' });
  if (!value.addedColumns && !value.changedTypes && !value.changedDefaults && !value.changedGenerated && !value.changedOrder && !value.changedForeignKeys && !value.changedPrimaryKey && !value.changedUniques && !value.changedChecks && !value.changedNotNull && !value.changedCollations || value.confirmation !== sqliteColumnsConfirmation(value.target, value.tables, value.removedColumns ? true : undefined, value.createdTables ?? value.createdViews) ||
    !validSqliteStructureCreatedScope(value.target, value.tables, value.createdTables, value.createdStatements, value.createdViews,
      value.copyCreatedTableData, value.createdDataTables) ||
    (value.createdStatements ?? 0) + (value.removedColumns ?? 0) + (value.renamedColumns ?? 0) >= value.sql.length || value.tables && value.tables[0] !== value.target.table) context.addIssue({ code: 'custom', message: 'SQLite重建预览数量或准确确认目标矛盾' }); }));
export const sqliteTableRebuildApplySchema = budget.pipe(z.object({ previewId: id, taskId: id, confirmation: z.string().min(1).max(1024),
  acknowledgements: sqliteObjectsAcknowledgementsSchema.optional() }).strict());
export const sqliteTableRebuildReleaseSchema = budget.pipe(z.object({ catalogueId: id.optional(), previewId: id.optional() }).strict().refine(value => !!value.catalogueId || !!value.previewId, '缺少要释放的SQLite表重建能力'));
export type SqliteTableRebuildInspectInput = z.infer<typeof sqliteTableRebuildInspectSchema>;
export type SqliteTableRebuildInspectOutput = z.infer<typeof sqliteTableRebuildInspectionSchema>;
export type SqliteTableRebuildPreviewInput = z.infer<typeof sqliteTableRebuildPreviewSchema>;
export type SqliteTableRebuildEdits = Pick<SqliteTableRebuildPreviewInput, 'changes' | 'additions' | 'dropColumns' | 'columnRenames' | 'indexActions' | 'triggerActions' |
  'columnOrder' | 'foreignKeyEdits' | 'primaryKeyEdit' | 'uniqueEdits' | 'checkEdits'>;
export type SqliteTableRebuildPreviewOutput = z.infer<typeof sqliteTableRebuildPreviewOutputSchema>;
export type SqliteTableRebuildApplyInput = z.infer<typeof sqliteTableRebuildApplySchema>;
export type SqliteTableRebuildReleaseInput = z.infer<typeof sqliteTableRebuildReleaseSchema>;
export const sqliteTableRebuildFactSchema = budget.pipe(z.object({ operationId: id, target: sqliteTableRebuildTargetSchema, tables: rebuildTables.optional(), removedColumns, ...sqliteStructureCreatedShape, triggers: sqliteSynchronizedTriggersSchema.optional(), phase: z.enum(['not-sent', 'writing', 'commit-pending', 'committed', 'rolled-back', 'unknown']), requestedStatements: z.number().int().min(1).max(sqliteTableRebuildLimits.statements), completedStatements: z.number().int().min(0).max(sqliteTableRebuildLimits.statements), sourceRows: rows, copiedRows: rows, verifiedRows: rows, commitMayHaveBeenSent: z.boolean(), commitAcknowledged: z.boolean(), rollbackAcknowledged: z.boolean() }).strict().superRefine((fact, context) => {
  if (![fact.sourceRows, fact.copiedRows, fact.verifiedRows].every(value => rows.safeParse(value).success)) return;
  if (BigInt(fact.verifiedRows) > BigInt(fact.copiedRows) || BigInt(fact.copiedRows) > BigInt(fact.sourceRows) || fact.phase === 'not-sent' && [fact.sourceRows, fact.copiedRows, fact.verifiedRows].some(value => value !== '0') || ['commit-pending', 'committed'].includes(fact.phase) && (fact.sourceRows !== fact.copiedRows || fact.sourceRows !== fact.verifiedRows)) context.addIssue({ code: 'custom', message: 'SQLite重建复制核验数量或提交边界矛盾' });
  if (!validSqliteStructureCreatedScope(fact.target, fact.tables, fact.createdTables, fact.createdStatements, fact.createdViews,
    fact.copyCreatedTableData, fact.createdDataTables) ||
    (fact.createdStatements ?? 0) + (fact.removedColumns ?? 0) >= fact.requestedStatements || fact.tables && fact.tables[0] !== fact.target.table || fact.triggers?.some(trigger => !(fact.tables ?? [fact.target.table]).includes(trigger.table))) context.addIssue({ code: 'custom', message: 'SQLite重建批次和首个目标表矛盾' });
  if (fact.completedStatements > fact.requestedStatements || fact.commitAcknowledged !== (fact.phase === 'committed') || fact.rollbackAcknowledged !== (fact.phase === 'rolled-back') || fact.commitAcknowledged && !fact.commitMayHaveBeenSent || ['commit-pending', 'committed'].includes(fact.phase) && (!fact.commitMayHaveBeenSent || fact.completedStatements !== fact.requestedStatements) || ['not-sent', 'writing'].includes(fact.phase) && fact.commitMayHaveBeenSent || fact.phase === 'not-sent' && fact.completedStatements !== 0) context.addIssue({ code: 'custom', message: 'SQLite表重建事务阶段、数量或确认事实矛盾' });
}));
export type SqliteTableRebuildFact = z.infer<typeof sqliteTableRebuildFactSchema>;
/** 持久化COMMIT前失败后的真实rollbackACK可收束maySent；已确认终态及计数不能倒退。 */
export function assertSqliteTableRebuildFactTransition(previous: SqliteTableRebuildFact, next: SqliteTableRebuildFact): void {
  const before = sqliteTableRebuildFactSchema.parse(previous), after = sqliteTableRebuildFactSchema.parse(next);
  const phases: Record<SqliteTableRebuildFact['phase'], readonly SqliteTableRebuildFact['phase'][]> = { 'not-sent': ['not-sent', 'writing', 'rolled-back', 'unknown'], writing: ['writing', 'commit-pending', 'rolled-back', 'unknown'], 'commit-pending': ['commit-pending', 'committed', 'rolled-back', 'unknown'], committed: ['committed'], 'rolled-back': ['rolled-back'], unknown: ['unknown', 'committed', 'rolled-back'] };
  if (before.operationId !== after.operationId || JSON.stringify(before.target) !== JSON.stringify(after.target) || JSON.stringify(before.tables) !== JSON.stringify(after.tables) ||
    JSON.stringify(before.createdTables) !== JSON.stringify(after.createdTables) || JSON.stringify(before.createdViews) !== JSON.stringify(after.createdViews) ||
    before.copyCreatedTableData !== after.copyCreatedTableData ||
    JSON.stringify(before.createdDataTables) !== JSON.stringify(after.createdDataTables) ||
    before.createdStatements !== after.createdStatements || before.removedColumns !== after.removedColumns || JSON.stringify(before.triggers) !== JSON.stringify(after.triggers) || before.requestedStatements !== after.requestedStatements || after.completedStatements < before.completedStatements || (['sourceRows', 'copiedRows', 'verifiedRows'] as const).some(key => BigInt(after[key]) < BigInt(before[key])) || before.commitMayHaveBeenSent && !after.commitMayHaveBeenSent && !after.rollbackAcknowledged || !phases[before.phase].includes(after.phase)) throw Error('SQLite表重建事务事实身份变化或倒退');
}
export const sqliteTableRebuildOutcomeSchema = budget.pipe(z.object({ operationId: id, target: sqliteTableRebuildTargetSchema, outcome: z.enum(['committed', 'rolled-back', 'not-sent', 'unknown']), fact: sqliteTableRebuildFactSchema, message: z.string().min(1).max(4096).refine(unicode), definitionVerified: z.boolean().optional(), cleanupWarning: z.boolean().optional() }).strict().superRefine((value, context) => { if (value.operationId !== value.fact.operationId || JSON.stringify(value.target) !== JSON.stringify(value.fact.target) || value.outcome !== value.fact.phase || value.definitionVerified && value.outcome !== 'committed') context.addIssue({ code: 'custom', message: 'SQLite表重建结果与原操作或确认事实矛盾' }); }));
export type SqliteTableRebuildOutcome = z.infer<typeof sqliteTableRebuildOutcomeSchema>;

export const sqliteTableRebuildMessages = { stale: 'SQLite重建目录、连接或预览已失效，请重新检查；不会自动重放。', readonly: 'SQLite连接为只读，不能重建表。', unknown: 'SQLite重建事务结果未知，请核对原表，禁止重复提交。', notSent: 'SQLite表重建尚未发送，原草稿保留。', running: '正在重建SQLite表；任务概要不保存字段、默认值、SQL或路径。', committed: 'SQLite重建事务已确认提交。', rolledBack: 'SQLite重建事务已确认整批回滚，草稿保留，未自动重试。', foreignDefinition: '外键原生定义与确认计划不一致，请重新读取并核对预览。', foreignUnavailable: '无法确认完整外键安全。请检查父表存在、父字段为匹配排序规则的唯一键或主键，以及现存外键关系；修复后重新预览。', foreignRows: '本批修改会产生新的外键违规行。请检查本表值在父键中存在，或修复原违规数据后重新预览。' } as const;
