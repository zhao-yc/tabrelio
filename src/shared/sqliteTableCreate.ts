import { z } from 'zod';
import { sqliteTransferFilterSchema } from './transferCompareScope';
export type { SqliteTransferSourceFilter } from './transferCompareScope';
import type { SqliteValue } from './sqliteInsertLiteral';
import { sqliteResultCellMatches } from './sqliteResultStorage';
import { mysqlSqliteSourceSchema } from './mysqlSqliteTransfer';
import { postgresSqliteSourceSchema } from './postgresSqliteTransfer';

/** 可视化新建只生成有界DDL；不接收表达式、查询正文、文件路径或任意SQLite选项。 */
export const sqliteTableCreateLimits = { columns: 128, indexes: 32, foreignKeys: 32, parts: 32, nameCharacters: 255, typeCharacters: 128, valueBytes: 64 * 1024, designBytes: 2 * 1024 * 1024, inputBytes: 2 * 1024 * 1024, statements: 34, previews: 64, previewBytes: 64 * 1024 * 1024, previewLifetimeMs: 5 * 60 * 1000 } as const;
export const sqliteTableCopyBatchLimit = 16;
export const sqliteTableCopyParentLimit = 128;
export const sqliteTableCopyTriggerLimit = 32;
export const sqliteTableCopySingleStatements = sqliteTableCreateLimits.statements + sqliteTableCopyTriggerLimit;
export const sqliteTableCopyBatchStatements = sqliteTableCopyBatchLimit * sqliteTableCreateLimits.statements + 1 + sqliteTableCopyTriggerLimit;
export const sqliteTableExistingTransferLimits = { columns: 128, rows: 100000, resultBytes: 16 * 1024 * 1024 } as const;
export const sqliteTableCopyBatchTitle = 'SQLite 批量数据传输';
export const sqliteTableCreateActions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE'] as const;
const encoder = new TextEncoder();
const unicode = (value: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value);
/** SQLite名称只按ASCII折叠；不把不同Unicode列名误合并。 */
const fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
const identifier = z.string().min(1).max(510).refine(value => value.length <= 510 && unicode(value) && value.trim().length > 0 && [...value].length <= sqliteTableCreateLimits.nameCharacters && !/[\u0000-\u001f\u007f-\u009f]/u.test(value), 'SQLite名称须为1～255个有效字符，不能包含控制字符');
const objectName = identifier.refine(value => !fold(value).startsWith('sqlite_'), 'SQLite表或索引名不能使用sqlite_保留前缀');
const declaredType = z.string().min(1).max(256).refine(value => value.length <= 256 && unicode(value) && value.trim().length > 0 && [...value].length <= sqliteTableCreateLimits.typeCharacters && !/[\u0000-\u001f\u007f-\u009f]/u.test(value), 'SQLite声明类型须为1～128个有效字符，不能包含控制字符');
const id = z.string().min(1).max(200).refine(value => unicode(value) && !value.includes('\0'), 'SQLite新建标识无效');
const dependencyObject = z.object({ name: objectName, kind: z.enum(['table', 'view']) }).strict();
const dependencyScope = { connectionId: id, taskId: z.uuid() };
export const sqliteTransferDependenciesSchema = z.discriminatedUnion('purpose', [
  z.object({ ...dependencyScope, purpose: z.literal('catalogue') }).strict(),
  z.object({ ...dependencyScope, purpose: z.literal('references'), objects: z.array(dependencyObject).min(1).max(sqliteTableCopyBatchLimit)
    .refine(items => new Set(items.map(item => fold(item.name))).size === items.length, 'SQLite 传输依赖对象名称不能重复') }).strict(),
]);
export type SqliteTransferDependenciesInput = z.infer<typeof sqliteTransferDependenciesSchema>;
export type SqliteTransferDependencyObject = z.infer<typeof dependencyObject>;
export type SqliteTransferCatalogueObject = { name: string; kind: SqliteTransferDependencyObject['kind'] | 'occupied' };
export type SqliteTransferDependenciesOutput = { purpose: 'catalogue'; entries: SqliteTransferCatalogueObject[] } |
  { purpose: 'references'; entries: (SqliteTransferDependencyObject & { references: string[] })[] };
const integer = z.string().min(1).max(20).regex(/^[+-]?[0-9]{1,19}$/).refine(value => {
  if (value.length > 20) return false;
  try { const number = BigInt(value); return number >= -9223372036854775808n && number <= 9223372036854775807n; } catch { return false; }
}, 'SQLite整数默认值必须在有符号64位范围内');
const real = z.string().min(1).max(128).regex(/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/).refine(value => Number.isFinite(Number(value)), 'SQLite实数默认值必须为有限数值');

/** 每种默认值独立严格分支；时钟常量不能夹带value或任意SQL表达式。 */
export const sqliteTableCreateDefaultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }).strict(), z.object({ kind: z.literal('null') }).strict(),
  z.object({ kind: z.literal('current-date') }).strict(), z.object({ kind: z.literal('current-time') }).strict(), z.object({ kind: z.literal('current-timestamp') }).strict(),
  z.object({ kind: z.literal('text'), value: z.string().max(sqliteTableCreateLimits.valueBytes).refine(value => value.length <= sqliteTableCreateLimits.valueBytes && unicode(value) && encoder.encode(value).length <= sqliteTableCreateLimits.valueBytes, 'SQLite文本默认值须为有效Unicode且不超过64KiB UTF8') }).strict(),
  z.object({ kind: z.literal('integer'), value: integer }).strict(), z.object({ kind: z.literal('real'), value: real }).strict(),
  z.object({ kind: z.literal('blob'), value: z.string().max(sqliteTableCreateLimits.valueBytes * 2).refine(value => value.length <= sqliteTableCreateLimits.valueBytes * 2 && value.length % 2 === 0 && /^[0-9a-fA-F]*$/.test(value), 'SQLite二进制默认值须为不超过64KiB的完整Hex字节') }).strict(),
]);
export type SqliteTableCreateDefault = z.infer<typeof sqliteTableCreateDefaultSchema>;
/** 新建表和原生ADD共用受限列定义；调用方另行检查各ALTER动作的原生限制。 */
export const sqliteTableCreateColumnSchema = z.object({ name: identifier, declaredType, nullable: z.boolean(), default: sqliteTableCreateDefaultSchema, collation: z.enum(['BINARY', 'NOCASE', 'RTRIM']).optional() }).strict();
export type SqliteTableCreateColumn = z.infer<typeof sqliteTableCreateColumnSchema>;
const parts = z.array(identifier).min(1).max(sqliteTableCreateLimits.parts);
const designShape = z.object({
  name: objectName,
  columns: z.array(sqliteTableCreateColumnSchema).min(1).max(sqliteTableCreateLimits.columns),
  primaryKey: z.array(identifier).max(sqliteTableCreateLimits.parts), autoIncrement: z.boolean(),
  indexes: z.array(z.object({ name: objectName, unique: z.boolean(), columns: z.array(z.object({ name: identifier, order: z.enum(['asc', 'desc']) }).strict()).min(1).max(sqliteTableCreateLimits.parts) }).strict()).max(sqliteTableCreateLimits.indexes),
  foreignKeys: z.array(z.object({ name: identifier, columns: parts, referencedTable: identifier, referencedColumns: parts, onDelete: z.enum(sqliteTableCreateActions), onUpdate: z.enum(sqliteTableCreateActions), deferred: z.boolean() }).strict()).max(sqliteTableCreateLimits.foreignKeys),
  strict: z.boolean(), withoutRowid: z.boolean(),
}).strict().superRefine((design, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', message });
  const columns = new Map(design.columns.map(column => [fold(column.name), column]));
  if (columns.size !== design.columns.length) issue('SQLite列名不能按ASCII大小写重复');
  const checkParts = (names: string[], local: boolean) => { if (new Set(names.map(fold)).size !== names.length) issue('SQLite键的有序字段不能重复'); if (local && names.some(name => !columns.has(fold(name)))) issue('SQLite键引用了未设计的字段'); };
  checkParts(design.primaryKey, true);
  if (design.primaryKey.some(name => columns.get(fold(name))?.nullable)) issue('SQLite主键的全部字段必须明确非空');
  if (design.withoutRowid && !design.primaryKey.length) issue('WITHOUT ROWID必须设置主键');
  if (design.autoIncrement) {
    const column = design.primaryKey.length === 1 ? columns.get(fold(design.primaryKey[0])) : undefined;
    if (design.withoutRowid || !column || fold(column.declaredType) !== 'integer' || column.default.kind !== 'none') issue('AUTOINCREMENT只允许普通表的单个INTEGER主键且不能设置默认值');
  }
  if (design.strict && design.columns.some(column => !['int', 'integer', 'real', 'text', 'blob', 'any'].includes(fold(column.declaredType)))) issue('STRICT仅接受INT、INTEGER、REAL、TEXT、BLOB或ANY');
  const objects = [design.name, ...design.indexes.map(index => index.name)];
  if (new Set(objects.map(fold)).size !== objects.length) issue('SQLite表名和显式索引名不能按ASCII大小写重复');
  if (new Set(design.foreignKeys.map(key => fold(key.name))).size !== design.foreignKeys.length) issue('SQLite外键约束名不能按ASCII大小写重复');
  for (const index of design.indexes) checkParts(index.columns.map(column => column.name), true);
  for (const key of design.foreignKeys) {
    checkParts(key.columns, true); checkParts(key.referencedColumns, fold(key.referencedTable) === fold(design.name));
    if (key.columns.length !== key.referencedColumns.length) issue('SQLite外键与引用字段数量必须一致');
  }
});

/** 深解析前按实际JSON UTF8字节计预算；拒绝访问器/循环/异常对象，避免先复制巨大草稿。 */
function withinBudget(value: unknown): boolean {
  let bytes = 0; const active = new Set<object>();
  const add = (size: number) => { bytes += size; return bytes <= sqliteTableCreateLimits.inputBytes; };
  const visit = (item: unknown, depth: number): boolean => {
    if (depth > 32) return false;
    if (typeof item === 'string') return item.length <= sqliteTableCreateLimits.inputBytes && add(encoder.encode(JSON.stringify(item)).length);
    if (item === null || typeof item === 'boolean' || typeof item === 'number') return add(JSON.stringify(item).length);
    if (!item || typeof item !== 'object' || active.has(item)) return false;
    const array = Array.isArray(item); if (array ? item.length > sqliteTableCreateLimits.columns : ![Object.prototype, null].includes(Object.getPrototypeOf(item))) return false;
    active.add(item); let first = true;
    try {
      if (!add(2)) return false;
      const keys = Reflect.ownKeys(item); if (keys.length > (array ? sqliteTableCreateLimits.columns + 1 : 32)) return false;
      for (const key of keys) {
        if (array && key === 'length') continue; if (typeof key !== 'string') return false;
        const descriptor = Object.getOwnPropertyDescriptor(item, key); if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) return false;
        if (!array && descriptor.value === undefined) continue;
        if (!first && !add(1)) return false; first = false;
        if (!array && !add(encoder.encode(JSON.stringify(key)).length + 1)) return false;
        if (!visit(descriptor.value, depth + 1)) return false;
      }
      // 稀疏数组不是完整设计；不能把空洞误计为零字节。
      return !array || keys.length === item.length + 1;
    } finally { active.delete(item); }
  };
  try { return visit(value, 0); } catch { return false; }
}
const budget = z.unknown().superRefine((value, context) => { if (!withinBudget(value)) context.addIssue({ code: 'custom', message: 'SQLite新建草稿格式无效或超过2MiB UTF8预算' }); });
export const sqliteTableCreateDesignSchema = budget.pipe(designShape);
export type SqliteTableCreateDesign = z.infer<typeof sqliteTableCreateDesignSchema>;

const stagedValue = z.union([
  z.null(), z.string().refine(unicode),
  z.object({ type: z.literal('integer'), value: z.string() }).strict().refine(value => sqliteResultCellMatches('i', value.value)),
  z.object({ type: z.literal('real'), value: z.string() }).strict().refine(value => sqliteResultCellMatches('r', value.value)),
  z.object({ type: z.literal('binary'), base64: z.string() }).strict().refine(value => sqliteResultCellMatches('b', value)),
]);
const stagedTable = z.object({ name: objectName, columns: z.array(identifier).min(1).max(sqliteTableCreateLimits.columns),
  rows: z.array(z.array(stagedValue).min(1).max(sqliteTableCreateLimits.columns)).min(1).max(100),
}).strict().refine(draft => new Set(draft.columns.map(fold)).size === draft.columns.length, '目标字段名称不能重复')
  .refine(draft => draft.rows.every(row => row.length === draft.columns.length), '暂存记录和目标字段数量不一致');
export type SqliteStagedTableCreate = z.infer<typeof stagedTable>;

/** 严格表的 ANY 保留混合存储类型和 REAL 负零。约束不从暂存的部分记录推断。 */
export function sqliteStagedTableDesign(draft: SqliteStagedTableCreate): SqliteTableCreateDesign {
  const nativeTypes = draft.columns.map((_, index) => {
    const types = new Set(draft.rows.flatMap(row => {
      const value = row[index];
      return value === null ? [] : [typeof value === 'string' ? 'TEXT' : value.type === 'integer' ? 'INTEGER' : value.type === 'binary' ? 'BLOB' : 'ANY'];
    }));
    return types.size === 1 ? [...types][0] : 'ANY';
  });
  return { name: draft.name, columns: draft.columns.map((name, index) => ({ name, declaredType: nativeTypes[index], nullable: true, default: { kind: 'none' } })),
    primaryKey: [], autoIncrement: false, indexes: [], foreignKeys: [], strict: true, withoutRowid: false };
}

/** SQL 预览只显示参数占位符。分批绑定保留每格类型，整组共享同一写事务。 */
export function buildSqliteStagedTableCreate(draft: SqliteStagedTableCreate, maximumParameters: number) {
  const plan = buildSqliteTableCreate(sqliteStagedTableDesign(draft));
  const parameters: Record<number, SqliteValue[]> = {};
  const prefix = 'INSERT INTO "main".' + quote(draft.name) + ' (' + draft.columns.map(quote).join(', ') + ') VALUES ';
  const group = '(' + draft.columns.map(() => '?').join(', ') + ')';
  const batchRows = Math.floor(maximumParameters / draft.columns.length);
  if (batchRows < 1) throw Error('暂存字段数超过 SQLite 绑定预算');
  for (let offset = 0; offset < draft.rows.length; offset += batchRows) {
    const batch = draft.rows.slice(offset, offset + batchRows);
    parameters[plan.sql.length] = batch.flat();
    plan.sql.push(prefix + batch.map(() => group).join(', '));
  }
  return { ...plan, parameters };
}

const target = z.object({ connectionId: id, database: z.literal('main'), table: objectName }).strict();
export type SqliteTableCreateTarget = z.infer<typeof target>;
const previewScope = { connectionId: id, database: z.literal('main'), taskId: id };
export const sqliteDatabaseSourceSchema = z.union([postgresSqliteSourceSchema, mysqlSqliteSourceSchema]);
export type SqliteDatabaseSource = z.infer<typeof sqliteDatabaseSourceSchema>;
const databaseTableDraft = z.object({
  source: sqliteDatabaseSourceSchema, name: objectName, mode: z.enum(['structure', 'data']),
  fields: z.array(z.object({ source: identifier, target: identifier, primary: z.literal(true).optional(), jsonb: z.literal(true).optional() }).strict())
    .min(1).max(sqliteTableCreateLimits.columns).optional(),
}).strict().refine(draft => !draft.fields || new Set(draft.fields.map(field => field.source)).size === draft.fields.length &&
  new Set(draft.fields.map(field => fold(field.target))).size === draft.fields.length, '来源和目标字段不能重复')
  .refine(draft => draft.mode === 'data' || !draft.source.filter, '仅建结构无需筛选来源记录');
export type SqliteDatabaseTableDraft = z.infer<typeof databaseTableDraft>;
const parentPair = z.object({ source: objectName, target: objectName }).strict();
export type SqliteTableCopyParentPair = z.infer<typeof parentPair>;
const parentTables = z.array(parentPair).min(1).max(sqliteTableCopyParentLimit).optional();
const uniquePairs = (pairs: readonly { source: string; name: string }[]) =>
  (['source', 'name'] as const).every(key => new Set(pairs.map(pair => fold(pair[key]))).size === pairs.length);
const distinctBindings = (copies: readonly { source: string; name: string }[], parents: readonly SqliteTableCopyParentPair[] = []) =>
  uniquePairs([...copies, ...parents.map(({ source, target }) => ({ source, name: target }))]);
export const sqliteTableCopyDraftSchema = z.object({ source: objectName, name: objectName, mode: z.enum(['structure', 'data']),
  sourceConnectionId: id.optional(), parentTables, includeTriggers: z.literal(true).optional(),
}).strict().refine(value => value.sourceConnectionId !== undefined || fold(value.source) !== fold(value.name), 'SQLite来源和副本名称必须不同')
  .refine(value => !value.parentTables || value.sourceConnectionId !== undefined, '已有父表配对仅用于跨文件复制')
  .refine(value => !value.parentTables || distinctBindings([value], value.parentTables), 'SQLite 新表与已有父表的来源和目标分别不能重复');
const copyPair = z.object({ source: objectName, name: objectName, sourceFilter: sqliteTransferFilterSchema.optional() }).strict();
const createCopyPair = copyPair.extend({ mode: sqliteTableCopyDraftSchema.shape.mode.optional() });
export const sqliteNewTableCopyDataSchema = z.object({
  mode: sqliteTableCopyDraftSchema.shape.mode, sourceFilter: sqliteTransferFilterSchema.optional(),
}).strict().refine(value => value.mode === 'data' || !value.sourceFilter, '仅结构传输不能指定来源筛选');
const validCreateCopyFilter = (pair: z.infer<typeof createCopyPair>, mode: 'structure' | 'data') =>
  (pair.mode ?? mode) === 'data' || !pair.sourceFilter;
export const sqliteTableCopyBatchDraftSchema = z.object({
  sourceConnectionId: id, mode: sqliteTableCopyDraftSchema.shape.mode,
  tables: z.array(createCopyPair).min(1).max(sqliteTableCopyBatchLimit),
  parentTables, includeTriggers: z.literal(true).optional(),
}).strict().refine(value => value.tables.length >= 2 || !!value.tables[0]?.sourceFilter || !!value.parentTables,
  '单表批次须指定来源筛选或已有父表配对')
  .refine(value => uniquePairs(value.tables), '批量复制的来源与目标表名分别不能重复')
  .refine(value => !value.parentTables || distinctBindings(value.tables, value.parentTables), 'SQLite 新表与已有父表的来源和目标分别不能重复')
  .refine(value => value.tables.every(table => validCreateCopyFilter(table, value.mode)), '仅结构传输不能指定来源筛选');
const appendColumns = z.array(z.object({ source: identifier, name: identifier }).strict()).max(sqliteTableExistingTransferLimits.columns)
  .refine(columns => new Set(columns.map(column => fold(column.name))).size === columns.length, '目标字段不能重复');
export const sqliteExistingTransferModes = ['append', 'merge', 'update-existing', 'skip-existing', 'replace'] as const;
export const sqliteTableTransferModes = ['structure', 'data', ...sqliteExistingTransferModes] as const;
const existingTransferMode = z.enum(sqliteExistingTransferModes);
const transferMode = z.enum(sqliteTableTransferModes);
export type SqliteExistingTransferMode = z.infer<typeof existingTransferMode>;
export type SqliteTableTransferMode = z.infer<typeof transferMode>;
export function writesExistingSqliteTables(mode: string): mode is z.infer<typeof existingTransferMode> {
  return existingTransferMode.safeParse(mode).success;
}
export function sqliteTableTransferUsesKey(mode: string): boolean {
  return mode === 'merge' || mode === 'update-existing' || mode === 'skip-existing';
}

export const sqliteTableTransferMatchKeySchema = z.object({
  name: identifier,
  columns: z.array(identifier).min(1).max(sqliteTableExistingTransferLimits.columns),
}).strict().refine(key => new Set(key.columns.map(fold)).size === key.columns.length, '匹配键字段不能重复');
export type SqliteTableTransferMatchKey = z.infer<typeof sqliteTableTransferMatchKeySchema>;

export function sameSqliteTableTransferMatchKey(left: SqliteTableTransferMatchKey, right: SqliteTableTransferMatchKey): boolean {
  return left.name === right.name && left.columns.length === right.columns.length &&
    left.columns.every((column, index) => column === right.columns[index]);
}

const transferForeignKey = z.object({ table: objectName,
  pairs: z.array(z.object({ local: identifier, remote: identifier.nullable() }).strict()).min(1).max(sqliteTableCreateLimits.parts),
}).strict();
export type SqliteTransferForeignKey = z.infer<typeof transferForeignKey>;

export function sameSqliteTransferForeignKey(left: SqliteTransferForeignKey, right: SqliteTransferForeignKey): boolean {
  return left.table === right.table && left.pairs.length === right.pairs.length &&
    left.pairs.every((pair, index) => pair.local === right.pairs[index].local && pair.remote === right.pairs[index].remote);
}

const transferForeignKeys = z.array(z.object({
  source: transferForeignKey, target: transferForeignKey, targetKey: sqliteTableTransferMatchKeySchema,
  sourceFields: z.array(identifier).min(1).max(sqliteTableExistingTransferLimits.columns),
}).strict().refine(value => value.sourceFields.length === value.targetKey.columns.length &&
  new Set(value.sourceFields.map(fold)).size === value.sourceFields.length, '请配对业务唯一键的全部来源父表字段'))
  // 每组需要两次联接，来源及更新目标也占 SQLite 的联接表名额。
  .min(1).max(sqliteTableCreateLimits.foreignKeys - 1);
export type SqliteTransferForeignKeyRemap = z.infer<typeof transferForeignKeys>[number];

export const sqliteExistingTransferAction = {
  append: '追加', merge: '合并', 'update-existing': '更新', 'skip-existing': '补入', replace: '替换',
  mixed: '传输', 'mixed-replace': '传输（含替换）',
} satisfies Record<SqliteExistingTransferMode | 'mixed' | 'mixed-replace', string>;
type SqliteExistingTransferAction = keyof typeof sqliteExistingTransferAction;

const transferPair = copyPair.extend({ mode: transferMode.optional(), columns: appendColumns.optional(),
  matchKey: sqliteTableTransferMatchKeySchema.optional(), targetFilter: sqliteTransferFilterSchema.optional(), foreignKeyRemaps: transferForeignKeys.optional() });
const transferView = z.object({ source: objectName, name: objectName }).strict();
/** 联合同步的补建清单只写入新表，沿用表、视图和已有父表的配对规则。 */
export const sqliteStructureViewsCopySchema = z.object({
  sourceConnectionId: id, mode: sqliteTableCopyDraftSchema.shape.mode, tables: z.array(createCopyPair).max(sqliteTableCopyBatchLimit),
  views: z.array(transferView).min(1).max(sqliteTableCopyBatchLimit), parentTables, includeTriggers: z.literal(true).optional(),
}).strict().refine(value => value.tables.length + value.views.length <= sqliteTableCopyBatchLimit &&
  (!(value.includeTriggers || value.mode === 'data') || value.tables.length > 0) &&
  distinctBindings([...value.tables, ...value.views], value.parentTables),
'SQLite 批内表、视图和已有表的来源及目标分别不能重复，且须符合批次预算')
  .refine(value => value.tables.every(table => validCreateCopyFilter(table, value.mode)), '仅结构传输不能指定来源筛选');
const transferDraft = z.object({ sourceConnectionId: id, mode: transferMode,
  tables: z.array(transferPair).max(sqliteTableCopyBatchLimit), views: z.array(transferView).min(1).max(sqliteTableCopyBatchLimit).optional(),
  parentTables, includeTriggers: z.literal(true).optional(),
}).strict().refine(value => value.tables.length + (value.views?.length ?? 0) <= sqliteTableCopyBatchLimit, '表和视图总数超过 SQLite 批量传输上限')
  .refine(value => !!value.views || value.tables.length >= 2 || value.tables.length === 1 &&
    (!!value.parentTables || !!value.tables[0].sourceFilter || writesExistingSqliteTables(value.tables[0].mode ?? value.mode)),
    '单表批次须选择来源筛选、已有父表配对、普通视图或已有目标表')
  .refine(value => !value.includeTriggers || value.tables.some(table => !writesExistingSqliteTables(table.mode ?? value.mode)),
    '复制触发器仅用于新建表')
  .refine(value => !value.parentTables || !!value.views || value.tables.some(table => !writesExistingSqliteTables(table.mode ?? value.mode)),
    '已有关系配对用于新建表或视图')
  .refine(value => distinctBindings([...value.tables, ...(value.views ?? [])], value.parentTables), 'SQLite 批内表、视图和已有父表的来源和目标分别不能重复')
  .refine(value => value.tables.every(table => (table.mode ?? value.mode) !== 'structure' || !table.sourceFilter), '仅结构传输不能指定来源筛选')
  .refine(value => value.tables.every(table => !table.columns && !table.foreignKeyRemaps || writesExistingSqliteTables(table.mode ?? value.mode)),
    '字段映射和外键转换仅适用于写入已有表')
  .refine(value => value.tables.every(table => table.columns?.length !== 0 || table.foreignKeyRemaps?.length), '每张目标表须映射至少一个字段')
  .refine(value => value.tables.every(table => !table.targetFilter || (table.mode ?? value.mode) === 'replace'), '目标筛选仅适用于替换现有表数据')
  .refine(value => value.tables.every(table => !table.matchKey || sqliteTableTransferUsesKey(table.mode ?? value.mode)), '匹配键仅适用于合并、仅更新和仅补入')
  .refine(value => value.tables.every(table => !table.matchKey || !table.columns ||
    table.matchKey.columns.every(name => table.columns!.some(column => fold(column.name) === fold(name)) ||
      table.foreignKeyRemaps?.some(link => link.target.pairs.some(pair => fold(pair.local) === fold(name))))), '请映射所选匹配键的全部字段');
export type SqliteTableCopyDraft = z.infer<typeof sqliteTableCopyDraftSchema>;
export type SqliteTableCopyBatchDraft = z.infer<typeof sqliteTableCopyBatchDraftSchema>;
export type SqliteTableTransferBatchDraft = z.infer<typeof transferDraft>;
export interface SqliteTableExistingTransferDraft {
  sourceConnectionId: string;
  mode: SqliteExistingTransferMode;
  tables: (Omit<z.infer<typeof transferPair>, 'mode'> & { mode?: SqliteExistingTransferMode })[];
}

/** 主进程和执行器使用实际逐表方式绑定回执。只要有替换就使用更明确的确认文字。 */
export function sqliteExistingTransferBatchAction(input: SqliteTableTransferBatchDraft): SqliteExistingTransferAction | undefined {
  const modes = new Set(input.tables.map(table => table.mode ?? input.mode));
  const existing = [...modes].filter(writesExistingSqliteTables);
  if (!existing.length) return undefined;
  return modes.size > 1 ? modes.has('replace') ? 'mixed-replace' : 'mixed' : existing[0];
}

export function sqliteTransferIncludesReplacement(action?: SqliteExistingTransferAction): boolean {
  return action === 'replace' || action === 'mixed-replace';
}
export interface SqliteTableTransferConfiguration {
  targetConnectionId: string;
  copy: SqliteTableTransferBatchDraft;
}

const sameFileTransferMessage = '同文件传输只写入已有表，批内来源和目标不能重叠，也不能同时修改外键转换的来源父表';

/** 同文件内没有独立的来源快照。任何写入都不能改变后续表对要读取的来源。 */
function validLocalTransfer(copy: SqliteTableTransferBatchDraft) {
  if (!copy.tables.length || copy.views || copy.parentTables || copy.includeTriggers) return false;
  const targets = new Set(copy.tables.map(table => fold(table.name)));
  return copy.tables.every(table => writesExistingSqliteTables(table.mode ?? copy.mode) && !targets.has(fold(table.source)) &&
    !table.foreignKeyRemaps?.some(link => targets.has(fold(link.source.table))));
}

function validCopySource(connectionId: string, copy: SqliteTableCopyDraft | SqliteTableTransferBatchDraft) {
  return copy.sourceConnectionId !== connectionId || 'tables' in copy && validLocalTransfer(copy);
}
/** 方案只保存批量配置，不能带预览能力、确认文字或任务 ID。 */
export const sqliteTableTransferConfigurationSchema: z.ZodType<SqliteTableTransferConfiguration> = budget.pipe(z.object({
  targetConnectionId: id, copy: transferDraft,
}).strict().refine(value => validCopySource(value.targetConnectionId, value.copy), sameFileTransferMessage));
export const sqliteTableCreatePreviewSchema = budget.pipe(z.union([
  z.object({ ...previewScope, design: sqliteTableCreateDesignSchema }).strict(),
  z.object({ ...previewScope, staged: stagedTable }).strict(),
  z.object({ ...previewScope, fromDatabase: databaseTableDraft }).strict(),
  z.object({ ...previewScope, copy: z.union([sqliteTableCopyDraftSchema, transferDraft]) }).strict()
    .refine(value => validCopySource(value.connectionId, value.copy), sameFileTransferMessage),
]));
export const sqliteTableCreateApplySchema = z.object({ previewId: id, taskId: id, confirmation: z.string().min(1).max(1024) }).strict();
export const sqliteTableCreateReleaseSchema = z.object({ previewId: id }).strict();
export type SqliteTableCreatePreviewInput = z.infer<typeof sqliteTableCreatePreviewSchema>;
export type SqliteTableCreateApplyInput = z.infer<typeof sqliteTableCreateApplySchema>;
export type SqliteTableCreateReleaseInput = z.infer<typeof sqliteTableCreateReleaseSchema>;
const transferCount = z.number().int().safe().nonnegative();
export const sqliteTransferRowsSchema = z.array(z.object({
  source: objectName, target: objectName, rows: transferCount,
  inserted: transferCount, updated: transferCount, deleted: transferCount,
  // 只返回实际参与按键写入的直接列名，不携带 SQL、来源值、写入许可或转换表达式。
  compareFields: z.array(z.object({ source: identifier, target: identifier, key: z.boolean() }).strict())
    .min(1).max(sqliteTableExistingTransferLimits.columns)
    .refine(fields => fields.some(field => field.key) &&
      new Set(fields.map(field => fold(field.target))).size === fields.length).optional(),
}).strict()).max(sqliteTableCopyBatchLimit);
export interface SqliteTableCreatePreviewOutput { previewId: string; target: SqliteTableCreateTarget; expiresAt: string; confirmation: string; sql: string[]; warnings: string[]; tables?: string[]; views?: string[]; triggerCount?: number;
  transferRows?: z.infer<typeof sqliteTransferRowsSchema>;
  databaseTransfer?: { rows: number | null; insertSql?: string }; }

/** 按表、视图的顺序绑定确认范围，仅迁移视图时使用首个视图关联原操作。 */
export function sqliteTableCreateNames(input: SqliteTableCreatePreviewInput): string[] {
  if ('design' in input) return [input.design.name];
  if ('staged' in input) return [input.staged.name];
  if ('fromDatabase' in input) return [input.fromDatabase.name];
  return 'tables' in input.copy ? [...input.copy.tables, ...(input.copy.views ?? [])].map(object => object.name) : [input.copy.name];
}

export function sqliteTableCreateConfirmation(names: readonly string[], action?: SqliteExistingTransferAction): string {
  const scope = names.length > 1 ? 'main' : 'main.' + names[0];
  return sqliteTransferIncludesReplacement(action) ? '替换 ' + scope : scope;
}
export const sqliteTableCreateFactSchema = z.object({
  operationId: id, target, action: z.enum([...sqliteExistingTransferModes, 'mixed', 'mixed-replace']).optional(), phase: z.enum(['not-sent', 'writing', 'commit-pending', 'committed', 'rolled-back', 'unknown']),
  requestedStatements: z.number().int().min(1).max(sqliteTableCopyBatchStatements), completedStatements: z.number().int().min(0).max(sqliteTableCopyBatchStatements),
  commitMayHaveBeenSent: z.boolean(), commitAcknowledged: z.boolean(), rollbackAcknowledged: z.boolean(),
}).strict().superRefine((fact, context) => {
  const issue = () => context.addIssue({ code: 'custom', message: 'SQLite新建表阶段、数量与提交/回滚确认事实矛盾' });
  if (fact.completedStatements > fact.requestedStatements || fact.commitAcknowledged && fact.rollbackAcknowledged) issue();
  if (fact.commitAcknowledged !== (fact.phase === 'committed') || fact.rollbackAcknowledged !== (fact.phase === 'rolled-back') || fact.commitAcknowledged && !fact.commitMayHaveBeenSent) issue();
  if (['commit-pending', 'committed'].includes(fact.phase) && (!fact.commitMayHaveBeenSent || fact.completedStatements !== fact.requestedStatements)) issue();
  if (['not-sent', 'writing'].includes(fact.phase) && fact.commitMayHaveBeenSent || fact.phase === 'not-sent' && fact.completedStatements !== 0) issue();
});
export type SqliteTableCreateFact = z.infer<typeof sqliteTableCreateFactSchema>;
export const sqliteTableCreateOutcomeSchema = z.object({ operationId: id, target, outcome: z.enum(['committed', 'rolled-back', 'not-sent', 'unknown']), fact: sqliteTableCreateFactSchema, message: z.string().min(1).max(4096).refine(unicode), definitionVerified: z.boolean(), cleanupWarning: z.boolean().optional() }).strict().superRefine((outcome, context) => {
  if (outcome.operationId !== outcome.fact.operationId || JSON.stringify(outcome.target) !== JSON.stringify(outcome.fact.target) || outcome.outcome !== outcome.fact.phase || outcome.definitionVerified && outcome.outcome !== 'committed') context.addIssue({ code: 'custom', message: 'SQLite新建表结果与原操作/目标/确认事实不一致' });
});
export type SqliteTableCreateOutcome = z.infer<typeof sqliteTableCreateOutcomeSchema>;
/** 原计数及ACK不能倒退；真实rollbackACK可收束尚未发送COMMIT的maySent，unknown可由后来ACK收束。 */
export function assertSqliteTableCreateFactTransition(previous: SqliteTableCreateFact, next: SqliteTableCreateFact): void {
  const before = sqliteTableCreateFactSchema.parse(previous), after = sqliteTableCreateFactSchema.parse(next);
  const transitions: Record<SqliteTableCreateFact['phase'], readonly SqliteTableCreateFact['phase'][]> = { 'not-sent': ['not-sent', 'writing', 'rolled-back', 'unknown'], writing: ['writing', 'commit-pending', 'rolled-back', 'unknown'], 'commit-pending': ['commit-pending', 'committed', 'rolled-back', 'unknown'], committed: ['committed'], 'rolled-back': ['rolled-back'], unknown: ['unknown', 'committed', 'rolled-back'] };
  if (before.operationId !== after.operationId || before.action !== after.action || JSON.stringify(before.target) !== JSON.stringify(after.target) || before.requestedStatements !== after.requestedStatements || after.completedStatements < before.completedStatements || before.commitMayHaveBeenSent && !after.commitMayHaveBeenSent && !after.rollbackAcknowledged || before.commitAcknowledged && !after.commitAcknowledged || before.rollbackAcknowledged && !after.rollbackAcknowledged || !transitions[before.phase].includes(after.phase)) throw Error('SQLite新建表事实身份变化或发生倒退');
}

/** 双引号整体引用名称和声明类型，类型字符串永远不能扩展为DEFAULT/约束/第二条语句。 */
function quote(value: string): string { return '"' + value.replaceAll('"', '""') + '"'; }
/** char(0)遵守目标库编码；平衡拼接保留首尾/连续NUL，又不让长文本形成线性表达式深度。 */
function textDefault(value: string): string {
  const literal = (text: string) => "'" + text.replaceAll("'", "''") + "'";
  if (!value.includes('\0')) return literal(value);
  const terms: string[] = [];
  for (const [index, part] of value.split('\0').entries()) { if (index) terms.push('char(0)'); terms.push(literal(part)); }
  const join = (start: number, end: number): string => { if (end - start === 1) return terms[start]; const middle = start + Math.floor((end - start) / 2); return '(' + join(start, middle) + ' || ' + join(middle, end) + ')'; };
  return join(0, terms.length);
}
function defaultSql(value: SqliteTableCreateDefault): string | undefined {
  switch (value.kind) {
    case 'none': return undefined; case 'null': return 'NULL'; case 'current-date': return 'CURRENT_DATE'; case 'current-time': return 'CURRENT_TIME'; case 'current-timestamp': return 'CURRENT_TIMESTAMP';
    case 'text': return textDefault(value.value);
    case 'integer': return BigInt(value.value).toString(); case 'real': return /[.eE]/.test(value.value) ? value.value : value.value + '.0'; case 'blob': return "X'" + value.value + "'";
  }
}
/** 默认值仅由严格typed分支构造，不能传入任意SQL表达式。 */
export function buildSqliteTableCreateDefault(input: SqliteTableCreateDefault): string | undefined { return defaultSql(sqliteTableCreateDefaultSchema.parse(input)); }
/** 保持新建表既有引用及默认值字节语义，不加入主键或任何额外约束。 */
export function buildSqliteTableCreateColumn(input: SqliteTableCreateColumn): string {
  const column = sqliteTableCreateColumnSchema.parse(input), value = defaultSql(column.default);
  return `${quote(column.name)} ${quote(column.declaredType)}${column.nullable ? '' : ' NOT NULL'}${column.collation ? ' COLLATE ' + column.collation : ''}${value === undefined ? '' : ' DEFAULT ' + value}`;
}
/** 预览及运行时冲突检测共用准确计划名；不包含SQLite自动索引或任何隐含对象。 */
export function sqliteTableCreatePlannedNames(input: SqliteTableCreateDesign): { table: string; indexes: string[] } { const design = sqliteTableCreateDesignSchema.parse(input); return { table: design.name, indexes: design.indexes.map(index => index.name) }; }
/** 唯一DDL构造器；返回原执行SQL及SQLite去掉main限定后的精确sqlite_schema预期。 */
export function buildSqliteTableCreate(input: SqliteTableCreateDesign): { sql: string[]; storedSql: { type: 'table' | 'index'; name: string; sql: string }[] } {
  const design = sqliteTableCreateDesignSchema.parse(input), columns = new Map(design.columns.map(column => [fold(column.name), column.name]));
  const local = (name: string) => { const actual = columns.get(fold(name)); if (!actual) throw Error('SQLite设计字段已失效'); return quote(actual); };
  const entries = design.columns.map(column => buildSqliteTableCreateColumn(column) + (design.autoIncrement && fold(column.name) === fold(design.primaryKey[0]) ? ' PRIMARY KEY AUTOINCREMENT' : ''));
  if (!design.autoIncrement && design.primaryKey.length) entries.push('PRIMARY KEY (' + design.primaryKey.map(local).join(', ') + ')');
  for (const key of design.foreignKeys) entries.push(`CONSTRAINT ${quote(key.name)} FOREIGN KEY (${key.columns.map(local).join(', ')}) REFERENCES ${quote(key.referencedTable)} (${key.referencedColumns.map(name => fold(key.referencedTable) === fold(design.name) ? local(name) : quote(name)).join(', ')}) ON DELETE ${key.onDelete} ON UPDATE ${key.onUpdate}${key.deferred ? ' DEFERRABLE INITIALLY DEFERRED' : ''}`);
  const suffix = [design.strict ? 'STRICT' : '', design.withoutRowid ? 'WITHOUT ROWID' : ''].filter(Boolean).join(', '), body = `${quote(design.name)} (${entries.join(', ')})${suffix ? ' ' + suffix : ''}`;
  const sql = ['CREATE TABLE main.' + body], storedSql: { type: 'table' | 'index'; name: string; sql: string }[] = [{ type: 'table', name: design.name, sql: 'CREATE TABLE ' + body }];
  for (const index of design.indexes) { const prefix = index.unique ? 'CREATE UNIQUE INDEX ' : 'CREATE INDEX ', body = `${quote(index.name)} ON ${quote(design.name)} (${index.columns.map(column => local(column.name) + ' ' + column.order.toUpperCase()).join(', ')})`; sql.push(prefix + 'main.' + body); storedSql.push({ type: 'index', name: index.name, sql: prefix + body }); }
  return { sql, storedSql };
}
export const sqliteTableCreateMessages = { committed: 'SQLite新表事务已确认提交。', rolledBack: 'SQLite新表事务已确认整批回滚，设计保留，未自动重试。', unknown: 'SQLite新表提交结果未知，请核对原数据库，禁止重复提交。', notSent: 'SQLite新表尚未发送，原设计保留。', running: '正在创建SQLite表；任务概要不保存设计、SQL或文件路径。', stale: 'SQLite原连接、目录或预览已失效，请重新预览；不会自动重放。' } as const;
