import { compileSqliteTableRebuildCopyDefinition, compileSqliteTableRebuildCheckedCopyDefinition, compileSqliteTableRebuildDefinition, inspectSqliteTableColumnDefinitions, inspectSqliteTableRebuildKeyLayout, inspectSqliteTablePrimaryKey, inspectSqliteTableChecks } from './sqliteTableRebuildPlan';
import { sqliteTableRebuildAdditionsSchema, sqliteTableRebuildChangesSchema, sqliteTableRebuildEditsSchema,
  resolveSqliteTableRebuildColumnOrder, sqliteTableRebuildAdditionHidden, sqliteTableRebuildDropColumnsSchema, sqliteTableRebuildInspectionSchema, sqliteTableRebuildLimits,
  type SqliteTableRebuildAddition, type SqliteTableRebuildChange, type SqliteTableRebuildEdits, type SqliteTableRebuildInspectOutput } from './sqliteTableRebuild';
import { buildSqliteIndexesGroupPlan, sqliteIndexesActionsSchema } from './sqliteIndexes';
import { assertSqliteStructureTriggerOwners, buildSqliteStructureTriggerPlan, parseSqliteObjectsCreateHeader } from './sqliteObjects';
import { sqliteTableForeignKeyEditsSchema, sqliteTableForeignKeyLimits, type SqliteTableForeignKeyEdit } from './sqliteTableForeignKeys';
import { sqliteTablePrimaryKeyEditSchema, type SqliteTablePrimaryKeyEdit } from './sqliteTablePrimaryKey';
import { sqliteTableUniqueEditsSchema, sqliteTableUniqueLimits, type SqliteTableUniqueEdit } from './sqliteTableUnique';
import { sqliteTableCheckEditsSchema, sqliteTableCheckLimits, type SqliteTableCheckEdit } from './sqliteTableChecks';
import { buildSqliteColumnsPlan, sqliteColumnRenameActionSchema, sqliteColumnsConfirmation } from './sqliteColumns';
import { sqliteTableCopyBatchLimit } from './sqliteTableCreate';

export interface SqliteTableRebuildNames { candidate: string; ordinal: string; verificationCandidate: string; verificationOrdinal: string; }
export type SqliteTableRebuildPlanSource = Pick<SqliteTableRebuildInspectOutput, 'target' | 'tableSql' | 'columns' | 'relatedObjects' | 'rowIdentity' | 'sequence' | 'withoutRowid' | 'strict'>;
export interface SqliteTableRebuildStep { role: 'candidate-create' | 'candidate-index' | 'original-copy' | 'verification-create' | 'verification-index' | 'verification-copy' | 'ordinal-index-drop' | 'ordinal-drop' | 'original-drop' | 'candidate-rename' | 'final-create' | 'final-copy' | 'candidate-drop' | 'restore-index' | 'restore-trigger' | 'verification-drop' | 'sequence-delete' | 'sequence-insert'; sql: string; }
const q = (value: string) => '"' + value.replaceAll('"', '""') + '"', fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());

const retainedObjectsWarning = '原索引、触发器、外键及视图定义保持；复制不执行原表的数据修改触发器。';

/** 先重建并核验原行。联合改名保留原字段名复制，最后由 SQLite 改写依赖引用。 */
export function buildSqliteTableRebuildGroupPlan(selections: readonly {
  source: SqliteTableRebuildPlanSource; names: SqliteTableRebuildNames; edits: SqliteTableRebuildEdits;
}[], createdObjects?: readonly string[]) {
  const [first, ...rest] = selections;
  const tableNames = selections.map(({ source }) => source.target.table);
  const tables = rest.length ? tableNames : undefined;
  const names = selections.flatMap(selection => Object.values(copySqliteTableRebuildNames(selection.names)));
  const allNames = [...tableNames, ...(createdObjects ?? [])];
  if (!first || selections.some(({ source }) => source.target.connectionId !== first.source.target.connectionId) ||
    allNames.length > sqliteTableCopyBatchLimit || new Set(allNames.map(fold)).size !== allNames.length || new Set(names).size !== names.length ||
    createdObjects?.some(name => names.includes(fold(name))))
    throw Error('SQLite重建批次须使用同一连接和不同目标表');
  const columnRenames = selections.flatMap(({ source, edits }) => {
    if (!edits.columnRenames) return [];
    const actions = edits.columnRenames.map(action => sqliteColumnRenameActionSchema.parse(action));
    const sourceNames = new Set(source.columns.map(column => column.name));
    const occupied = new Set([...sourceNames, ...(edits.additions ?? []).map(column => column.name)].map(fold));
    for (const { name, newName } of actions) {
      if (!sourceNames.delete(name) || occupied.has(fold(newName))) throw Error('SQLite重建字段配对发生变化或新列名已被占用');
      occupied.add(fold(newName));
    }
    return [{ table: source.target.table, actions, sql: buildSqliteColumnsPlan(source.target, actions).sql }];
  });
  if (columnRenames.length && (createdObjects?.length || selections.some(({ edits }) => edits.dropColumns || edits.columnOrder ||
      edits.indexActions || edits.triggerActions || edits.checkEdits || edits.uniqueEdits || edits.primaryKeyEdit || edits.foreignKeyEdits)))
    throw Error('SQLite改名与字段属性可同批同步，调整顺序及其它结构操作需单独预览');
  const renamedColumns = columnRenames.reduce((total, entry) => total + entry.actions.length, 0);
  const columnDrops = selections.flatMap(({ source, edits }) => {
    if (!edits.dropColumns) return [];
    const columns = sqliteTableRebuildDropColumnsSchema.parse(edits.dropColumns), dropped = new Set(columns);
    const simple = new Set(inspectSqliteTableColumnDefinitions({
      table: source.target.table, tableSql: source.tableSql, columns: source.columns,
    }).filter(column => column.simple).map(column => column.name));
    if (columns.some(name => !simple.has(name) || source.columns.find(column => column.name === name)?.primaryKey !== 0 ||
      edits.changes.some(change => fold(change.column) === fold(name))) ||
      !edits.additions?.some(column => sqliteTableRebuildAdditionHidden(column) === 0) && !source.columns.some(column => column.hidden === 0 && !dropped.has(column.name)))
      throw Error('SQLite重建只能删除明确选中且未同时修改的普通字段，并需保留至少一个普通字段');
    const actions = columns.map(name => ({ kind: 'drop' as const, name }));
    return [{ table: source.target.table, columns, sql: buildSqliteColumnsPlan(source.target, actions).sql }];
  });
  const removedColumns = columnDrops.reduce((total, entry) => total + entry.columns.length, 0);
  if (removedColumns + renamedColumns + selections.reduce((total, { edits }) => total + edits.changes.length + (edits.additions?.length ?? 0), 0) > sqliteTableRebuildLimits.changes)
    throw Error('SQLite重建批次字段数量超过预算');
  const indexed = selections.flatMap(({ source, edits }) => {
    if (!edits.indexActions) return [];
    const actions = sqliteIndexesActionsSchema.parse(edits.indexActions);
    const drops = actions.filter(action => action.kind === 'drop');
    for (const action of drops) if (!source.relatedObjects.some(object => object.type === 'index' && object.sql !== null &&
      fold(object.name) === fold(action.name) && object.table === source.target.table))
      throw Error('SQLite选中索引已变化，无法确认准确所属表');
    return [{ target: source.target, actions: [...drops, ...actions.filter(action => action.kind === 'create')],
      columns: [...source.columns.filter(column => !edits.dropColumns?.includes(column.name)).map(column => column.name),
        ...(edits.additions ?? []).map(column => column.name)] }];
  });
  const indexes = indexed.length ? buildSqliteIndexesGroupPlan(indexed) : undefined;
  const removed = new Set(indexes?.plans.flatMap(plan => plan.removed.map(fold)));
  const triggerPlan = buildSqliteStructureTriggerPlan(selections.map(({ source, edits }) =>
    ({ target: source.target, triggerActions: edits.triggerActions })));
  if (triggerPlan) assertSqliteStructureTriggerOwners(triggerPlan.triggers, first.source.relatedObjects);
  const removedTriggers = new Set(triggerPlan?.triggers.filter(trigger => trigger.action !== 'create').map(trigger => fold(trigger.name)));
  const compile = ({ source, names, edits }: (typeof selections)[number]) => {
    const { changes, additions, columnOrder, foreignKeyEdits, primaryKeyEdit, uniqueEdits, checkEdits } = edits;
    const advanced = foreignKeyEdits || primaryKeyEdit || uniqueEdits || checkEdits;
    if (!changes.length && !additions && !columnOrder && !advanced && (edits.indexActions || edits.triggerActions || edits.dropColumns || edits.columnRenames)) return undefined;
    const target = indexes || triggerPlan ? { ...source, relatedObjects: source.relatedObjects.filter(object =>
      !(object.type === 'index' && removed.has(fold(object.name)) || object.type === 'trigger' && removedTriggers.has(fold(object.name)))) } : source;
    return buildSqliteTableRebuildPlan(target, changes, names, columnOrder, foreignKeyEdits, primaryKeyEdit, uniqueEdits, checkEdits, additions);
  };
  const primary = compile(first);
  if (!primary) throw Error('SQLite重建首个目标须包含字段或约束重建');
  type TablePlan = ReturnType<typeof buildSqliteTableRebuildPlan>;
  const compiled: [TablePlan, ...(TablePlan | undefined)[]] = [primary, ...rest.map(compile)];
  const plans = compiled.filter((plan): plan is TablePlan => plan !== undefined);
  const sum = (count: (plan: TablePlan) => number) => plans.reduce((total, plan) => total + count(plan), 0);
  const dropSql = indexes?.sql.slice(0, indexes.removed) ?? [], createSql = indexes?.sql.slice(indexes.removed) ?? [];
  const sql = [...(triggerPlan?.dropSql ?? []), ...dropSql, ...plans.flatMap(plan => plan.sql), ...columnDrops.flatMap(plan => plan.sql), ...createSql,
    ...(triggerPlan?.stored.map(trigger => trigger.sql) ?? []), ...columnRenames.flatMap(plan => plan.sql)];
  if (sql.length > sqliteTableRebuildLimits.statements ||
    new TextEncoder().encode(JSON.stringify(sql)).length > sqliteTableRebuildLimits.ddlBytes)
    throw Error('SQLite完整重建批次超过SQL预算');
  const changedChecks = sum(plan => plan.changedChecks ?? 0), changedUniques = sum(plan => plan.changedUniques ?? 0);
  const changedForeignKeys = sum(plan => plan.changedForeignKeys ?? 0), changedPrimaryKey = plans.some(plan => plan.changedPrimaryKey);
  if (changedChecks > sqliteTableCheckLimits.edits || changedUniques > sqliteTableUniqueLimits.edits || changedForeignKeys > sqliteTableForeignKeyLimits.edits)
    throw Error('SQLite重建批次约束数量超过预算');
  const changedOrder = plans.some(plan => plan.changedOrder);
  const changedCollations = sum(plan => plan.changedCollations ?? 0);
  const changedNotNull = sum(plan => plan.changedNotNull ?? 0), changedGenerated = sum(plan => plan.changedGenerated ?? 0), addedColumns = sum(plan => plan.additions?.length ?? 0);
  const warnings = [...new Set(plans.flatMap(plan => plan.warnings))];
  const summary = { sql, ...(tables ? { tables } : {}),
    confirmation: sqliteColumnsConfirmation(first.source.target, tables, removedColumns ? true : undefined, createdObjects),
    changedTypes: sum(plan => plan.changedTypes), changedDefaults: sum(plan => plan.changedDefaults),
    ...(changedCollations ? { changedCollations } : {}),
    ...(changedGenerated ? { changedGenerated } : {}),
    ...(addedColumns ? { addedColumns } : {}), ...(changedNotNull ? { changedNotNull } : {}),
    ...(removedColumns ? { removedColumns } : {}),
    ...(renamedColumns ? { renamedColumns } : {}),
    ...(changedChecks ? { changedChecks } : {}), ...(changedUniques ? { changedUniques } : {}),
    ...(changedPrimaryKey ? { changedPrimaryKey: true as const } : {}), ...(changedOrder ? { changedOrder: true as const } : {}),
    ...(changedForeignKeys ? { changedForeignKeys } : {}),
    ...(indexes ? { indexes: { added: indexes.added, removed: indexes.removed } } : {}),
    ...(triggerPlan ? { triggers: triggerPlan.triggers, requiredAcknowledgements: triggerPlan.requiredAcknowledgements } : {}),
    warnings: [...(renamedColumns ? ['先按原字段名重建并核对记录，再原生重命名所选字段。请核对视图输出及隐式联接。'] : []),
      ...(createdObjects ? ['重建已有表及索引后补建所选对象。提交前核对外键、视图输出和触发器。'] : []),
      ...(triggerPlan ? ['先移除所选旧触发器，字段及索引就位后安装所选触发器，并编译事件和正文。'] : []),
      ...(indexes ? ['同一事务先移除所选旧索引，再重建字段和创建所选索引，提交前复核最终外键。'] :
        tables ? ['按预览顺序重建所选表，同一事务提交或整批回滚。'] : []),
      ...warnings.filter(warning => !(indexes || triggerPlan || renamedColumns) || warning !== retainedObjectsWarning)],
  };
  const indexPlan = indexes ? { dropSql, createSql, selections: indexed, removed: [...removed],
    stored: indexes.plans.flatMap((plan, index) => plan.storedSql.map(item => ({ ...item, table: indexed[index].target.table }))) } : undefined;
  return { compiled, summary, indexPlan, triggerPlan, columnDrops, columnRenames };
}

/** 四个随机名称由Main签发，不从Runtime返回的SQL反推；严格复制不能透传任意能力。 */
export function copySqliteTableRebuildNames(raw: unknown): SqliteTableRebuildNames {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) throw Error('SQLite重建私有名称能力无效');
  const keys = ['candidate', 'ordinal', 'verificationCandidate', 'verificationOrdinal'] as const, ownKeys = Reflect.ownKeys(raw); if (ownKeys.length !== keys.length || ownKeys.some(key => typeof key !== 'string' || !keys.includes(key as typeof keys[number]))) throw Error('SQLite重建私有名称能力无效');
  const values = Object.create(null) as Record<typeof keys[number], string>;
  for (const key of keys) { const descriptor = Object.getOwnPropertyDescriptor(raw, key), value = descriptor?.value; if (!descriptor?.enumerable || !('value' in descriptor) || typeof value !== 'string' || !(key === 'candidate' || key === 'verificationCandidate' ? /^__dbark_rebuild_[a-f0-9]{32}$/.test(value) && value.length === 48 : /^__dbark_rebuild_order_[a-f0-9]{32}$/.test(value) && value.length === 54)) throw Error('SQLite重建私有名称能力无效'); values[key] = value; }
  if (new Set(Object.values(values)).size !== keys.length) throw Error('SQLite重建私有名称不能重复'); return { ...values };
}
/** 候选仍须由native复核真实rowid；三别名全被遮蔽且原IPK被移除时不能假冒身份。 */
function candidateIdentity(source: SqliteTableRebuildPlanSource, changes: readonly SqliteTableRebuildChange[], additions?: readonly SqliteTableRebuildAddition[]): SqliteTableRebuildInspectOutput['rowIdentity'] {
  if (source.rowIdentity.kind === 'primary-key') return { kind: 'primary-key', columns: [...source.rowIdentity.columns] };
  const originalAlias = source.columns.find(column => fold(column.name) === fold(source.rowIdentity.kind === 'rowid' ? source.rowIdentity.source : ''));
  if (originalAlias) { const changed = changes.find(change => fold(change.column) === fold(originalAlias.name)); if ((changed?.declaredType ?? originalAlias.declaredType).toUpperCase() === 'INTEGER') return { kind: 'rowid', source: originalAlias.name }; }
  const names = new Set([...source.columns, ...(additions ?? [])].map(column => fold(column.name)));
  const alias = ['_rowid_', 'rowid', 'oid'].find(name => !names.has(name)); if (alias) return { kind: 'rowid', source: alias };
  throw Error('SQLite类型修改使候选真实rowid不可访问，无法证明物理行身份保持');
}
/** 固定INSERT OR ABORT显式复制普通列/真实rowid，生成列留native计算；排序从不取旧ordinal。 */
function copySql(sourceTable: string, targetTable: string, ordinal: string | undefined, copied: string[], sourceIdentity: SqliteTableRebuildInspectOutput['rowIdentity'], targetIdentity: SqliteTableRebuildInspectOutput['rowIdentity']): string {
  const target = [...copied], source = copied.map(q);
  if (sourceIdentity.kind === 'rowid' && targetIdentity.kind === 'rowid' && !target.some(name => fold(name) === fold(targetIdentity.source))) { target.push(targetIdentity.source); source.push(q(sourceIdentity.source)); }
  const order = sourceIdentity.kind === 'rowid' ? [sourceIdentity.source] : sourceIdentity.columns;
  if (ordinal !== undefined) { target.push(ordinal); source.push('ROW_NUMBER() OVER(ORDER BY ' + order.map(name => q(name) + ' COLLATE BINARY ASC').join(',') + ')'); }
  return 'INSERT OR ABORT INTO main.' + q(targetTable) + '(' + target.map(q).join(',') + ') SELECT ' + source.join(',') + ' FROM main.' + q(sourceTable);
}
/** 仅扫描INDEX头的必要token核种类/归属；正文和单语句边界仍由native处理，不正则改写SQL。 */
function assertIndexHeader(sql: string, expectedName: string, table: string): void {
  let offset = 0;
  const skip = () => { for (;;) { while (offset < sql.length && /[\t\n\v\f\r \uFEFF]/.test(sql[offset])) offset++; if (sql.startsWith('--', offset)) { const end = sql.indexOf('\n', offset + 2); offset = end < 0 ? sql.length : end + 1; } else if (sql.startsWith('/*', offset)) { const end = sql.indexOf('*/', offset + 2); offset = end < 0 ? sql.length : end + 2; } else return; } };
  const token = (): { value: string; quoted: boolean } => {
    skip(); const first = sql[offset++]; if (!first) throw Error('SQLite原索引CREATE头不完整');
    if (['"', "'", '`', '['].includes(first)) { const close = first === '[' ? ']' : first; let value = ''; while (offset < sql.length) { const character = sql[offset++]; if (character === close) { if (first !== '[' && sql[offset] === close) { value += close; offset++; } else return { value, quoted: true }; } else value += character; if (value.length > 512) throw Error('SQLite原索引名称超过预算'); } throw Error('SQLite原索引引用名未结束'); }
    if (!/[A-Za-z_\u0080-\uffff]/.test(first)) throw Error('SQLite原索引CREATE头无效'); const start = offset - 1; while (offset < sql.length && /[A-Za-z0-9_$\u0080-\uffff]/.test(sql[offset])) { offset++; if (offset - start > 512) throw Error('SQLite原索引名称超过预算'); } return { value: sql.slice(start, offset), quoted: false };
  };
  const keyword = (value: { value: string; quoted: boolean }, expected: string) => !value.quoted && fold(value.value) === expected;
  const name = () => { let first = token(); if (!first.quoted && fold(first.value) === 'if') throw Error('SQLite原索引不能含静默IF NOT EXISTS'); skip(); if (sql[offset] === '.') { offset++; if (fold(first.value) !== 'main') throw Error('SQLite原索引只能属于main'); first = token(); } return first.value; };
  if (!keyword(token(), 'create')) throw Error('SQLite原索引必须为准确CREATE INDEX'); let kind = token(); if (keyword(kind, 'unique')) kind = token();
  if (!keyword(kind, 'index') || name() !== expectedName || !keyword(token(), 'on') || fold(name()) !== fold(table)) throw Error('SQLite原索引种类、名称或准确所属表不一致');
}
/** Main与Runtime共同重算全部固定SQL；此函数无数据库访问，不签发执行权或试写DDL。 */
export function buildSqliteTableRebuildPlan(source: SqliteTableRebuildPlanSource, rawChanges: readonly SqliteTableRebuildChange[], rawNames: SqliteTableRebuildNames, rawColumnOrder?: readonly string[], rawForeignKeyEdits?: readonly SqliteTableForeignKeyEdit[], rawPrimaryKeyEdit?: SqliteTablePrimaryKeyEdit, rawUniqueEdits?: readonly SqliteTableUniqueEdit[], rawCheckEdits?: readonly SqliteTableCheckEdit[], rawAdditions?: readonly SqliteTableRebuildAddition[]) {
  const additions = rawAdditions === undefined ? undefined : sqliteTableRebuildAdditionsSchema.parse(rawAdditions);
  const foreignKeyEdits = rawForeignKeyEdits === undefined ? undefined : sqliteTableForeignKeyEditsSchema.parse(rawForeignKeyEdits);
  const uniqueEdits = rawUniqueEdits === undefined ? undefined : sqliteTableUniqueEditsSchema.parse(rawUniqueEdits);
  const checkEdits = rawCheckEdits === undefined ? undefined : sqliteTableCheckEditsSchema.parse(rawCheckEdits);
  const primaryKeyEdit = rawPrimaryKeyEdit === undefined ? undefined : sqliteTablePrimaryKeyEditSchema.parse(rawPrimaryKeyEdit);
  const names = copySqliteTableRebuildNames(rawNames);
  const columnOrder = rawColumnOrder === undefined ? undefined : resolveSqliteTableRebuildColumnOrder(rawColumnOrder,
    source.columns.map(column => column.name), additions?.map(column => column.name) ?? []);
  const changes = (columnOrder || foreignKeyEdits || primaryKeyEdit || uniqueEdits || checkEdits || additions ? sqliteTableRebuildEditsSchema : sqliteTableRebuildChangesSchema).parse(rawChanges);
  // 复用公开目录校验，不允许拼凑一个不符合真实字段/行身份合同的计划来源。
  sqliteTableRebuildInspectionSchema.parse({ ...source, catalogueId: '计划来源', readOnly: false, expiresAt: new Date(0).toISOString() });
  const changedCollations = changes.filter(change => change.collation !== undefined).length;
  if (changedCollations && changes.some(change => change.collation !== undefined &&
    !source.columns.some(column => fold(column.name) === fold(change.column) && column.primaryKey === 0 && column.hidden === 0)))
    throw Error('SQLite 排序规则补丁须指向已有非主键普通字段');
  for (const name of Object.values(names)) if (additions?.some(column => fold(column.name) === fold(name)) || source.relatedObjects.some(object => fold(object.name) === fold(name)) || source.columns.some(column => fold(column.name) === fold(name))) throw Error('SQLite重建私有名称已被原目录占用');
  const compileInput = { table: source.target.table, tableSql: source.tableSql, columns: source.columns.map(column => ({ name: column.name, hidden: column.hidden })), changes, ...(additions ? { additions } : {}), ...(columnOrder ? { columnOrder } : {}), ...(foreignKeyEdits ? { foreignKeyEdits } : {}), ...(primaryKeyEdit ? { primaryKeyEdit } : {}), ...(uniqueEdits ? { uniqueEdits } : {}), ...(checkEdits ? { checkEdits } : {}) };
  const changedNotNull = changes.filter(change => change.notNull !== undefined).length;
  const final = primaryKeyEdit || changedNotNull ? compileSqliteTableRebuildDefinition({ ...compileInput, candidateName: names.candidate }) : undefined;
  const addedKinds = new Map(additions?.map(column => [column.name, sqliteTableRebuildAdditionHidden(column)]));
  const keyLayout = final ? inspectSqliteTableRebuildKeyLayout({ table: names.candidate, tableSql: final.candidateSql,
    columns: final.columnMapping.map(({ name }) => ({ name, hidden: addedKinds.get(name) ?? source.columns.find(original => original.name === name)!.hidden })),
  }) : undefined;
  // 保留既有未限定CHECK路径的SQL；已有本表限定引用也须走原名CREATE，不能只支持新增CHECK。
  const checked = checkEdits || inspectSqliteTableChecks(compileInput).length ? compileSqliteTableRebuildCheckedCopyDefinition({ ...compileInput, candidateName: names.candidate }, names.ordinal) : undefined;
  const checkCopy = checked && (checkEdits || checked.qualifiedCheckReferences) ? { finalSql: checked.finalSql, privateSql: checked.privateSql } : undefined;
  const candidate = checkCopy ? checked! : compileSqliteTableRebuildCopyDefinition({ ...compileInput, candidateName: names.candidate }, names.ordinal), verification = checkCopy ? compileSqliteTableRebuildCheckedCopyDefinition({ ...compileInput, candidateName: names.verificationCandidate }, names.verificationOrdinal) : compileSqliteTableRebuildCopyDefinition({ ...compileInput, candidateName: names.verificationCandidate }, names.verificationOrdinal), identity = keyLayout?.rowIdentity ?? candidateIdentity(source, changes, additions), copied = candidate.columnMapping.filter(column => column.copy).map(column => column.name);
  const newNames = new Set(additions?.map(column => column.name));
  const originalCopied = additions ? copied.filter(name => !newNames.has(name)) : copied;
  // 新增的 INTEGER PRIMARY KEY 没有旧字段值，copySql 将真实旧 rowid 复制到这个别名。
  const rowidChanged = !!primaryKeyEdit && identity.kind === 'rowid' && source.rowIdentity.kind === 'rowid' && identity.source !== source.rowIdentity.source && originalCopied.includes(identity.source);
  const originalPrimary = primaryKeyEdit ? inspectSqliteTablePrimaryKey(compileInput).primaryKey : undefined;
  const sequenceChanged = !!primaryKeyEdit && (keyLayout!.autoIncrement !== !!originalPrimary?.autoIncrement || !!keyLayout!.autoIncrement && (primaryKeyEdit.kind === 'remove' || fold(primaryKeyEdit.definition.columns[0].column) !== fold(originalPrimary?.columns[0].column ?? '')));
  if ([candidate.ordinalIndex, verification.ordinalIndex].some(name => source.relatedObjects.some(object => fold(object.name) === fold(name)))) throw Error('SQLite重建内部唯一索引名称已被原目录占用');
  const steps: SqliteTableRebuildStep[] = [
    { role: 'candidate-create', sql: candidate.candidateSql }, { role: 'candidate-index', sql: candidate.createOrdinalIndexSql },
    { role: 'original-copy', sql: copySql(source.target.table, names.candidate, names.ordinal, originalCopied, source.rowIdentity, identity) },
    { role: 'verification-create', sql: verification.candidateSql }, { role: 'verification-index', sql: verification.createOrdinalIndexSql },
    { role: 'verification-copy', sql: copySql(names.candidate, names.verificationCandidate, names.verificationOrdinal, copied, identity, identity) },
    { role: 'ordinal-index-drop', sql: candidate.removeOrdinalSql[0] }, { role: 'ordinal-drop', sql: candidate.removeOrdinalSql[1] },
    { role: 'original-drop', sql: 'DROP TABLE main.' + q(source.target.table) },
  ];
  if (checkCopy) steps.push({ role: 'final-create', sql: checkCopy.finalSql }, { role: 'final-copy', sql: copySql(names.candidate, source.target.table, undefined, copied, identity, identity) });
  else steps.push({ role: 'candidate-rename', sql: 'ALTER TABLE main.' + q(names.candidate) + ' RENAME TO ' + q(source.target.table) });
  for (const object of source.relatedObjects) if (object.type === 'index' && fold(object.table) === fold(source.target.table) && object.sql !== null) { assertIndexHeader(object.sql, object.name, source.target.table); steps.push({ role: 'restore-index', sql: object.sql }); }
  for (const object of source.relatedObjects) if (object.type === 'trigger' && fold(object.table) === fold(source.target.table)) { if (!object.sql) throw Error('SQLite原附属触发器SQL缺失'); const header = parseSqliteObjectsCreateHeader(object.sql); if (header.kind !== 'trigger' || header.name !== object.name) throw Error('SQLite原触发器CREATE头与准确目录不一致'); steps.push({ role: 'restore-trigger', sql: object.sql }); }
  steps.push({ role: 'verification-drop', sql: 'DROP TABLE main.' + q(names.verificationCandidate) });
  if (checkCopy) steps.push({ role: 'candidate-drop', sql: 'DROP TABLE main.' + q(names.candidate) });
  if (!sequenceChanged && source.relatedObjects.some(object => object.type === 'table' && object.name === 'sqlite_sequence')) steps.push({ role: 'sequence-delete', sql: 'DELETE FROM main.sqlite_sequence WHERE name=?' }, { role: 'sequence-insert', sql: 'INSERT INTO main.sqlite_sequence(rowid,name,seq) SELECT ?,?,? WHERE ?' });
  const sql = steps.map(step => step.sql); if (steps.length > sqliteTableRebuildLimits.statements || new TextEncoder().encode(JSON.stringify(sql)).length > sqliteTableRebuildLimits.ddlBytes) throw Error('SQLite完整重建计划超过SQL预算');
  const generatedCount = additions?.filter(column => 'generation' in column).length ?? 0;
  const newRowidAlias = identity.kind === 'rowid' && newNames.has(identity.source);
  const defaultFilled = (additions?.length ?? 0) - generatedCount - Number(newRowidAlias);
  const additionWarnings = [
    ...(defaultFilled ? [`新增 ${defaultFilled} 个普通字段。旧记录由目标默认值填充。`] : []),
    ...(newRowidAlias ? ['新增整数主键使用原物理行号填充目标存量记录。'] : []),
  ];
  const changedTypes = changes.filter(change => change.declaredType !== undefined).length, changedDefaults = changes.filter(change => change.default !== undefined).length;
  const changedGenerated = changes.filter(change => change.generation !== undefined || change.ordinary !== undefined).length;
  return { names, changes, ...(additions ? { additions } : {}), ...(changedCollations ? { changedCollations } : {}), ...(changedNotNull ? { changedNotNull } : {}), ...(keyLayout ? { keyLayout } : {}), ...(checkCopy ? { checkCopy } : {}), ...(checkEdits ? { checkEdits, changedChecks: checkEdits.length } : {}), ...(uniqueEdits ? { uniqueEdits, changedUniques: uniqueEdits.length } : {}), ...(primaryKeyEdit ? { primaryKeyEdit, changedPrimaryKey: true as const, finalSql: final!.candidateSql, rowidChanged, sequenceChanged } : {}), ...(foreignKeyEdits ? { foreignKeyEdits, changedForeignKeys: foreignKeyEdits.length } : {}), changedOrder: columnOrder !== undefined, ...(columnOrder ? { columnOrder } : {}), candidate, verification, candidateRowIdentity: identity, steps, sql, changedTypes, changedDefaults, ...(changedGenerated ? { changedGenerated } : {}), losslessColumns: changes.filter(change => change.declaredType !== undefined && source.columns.find(column => fold(column.name) === fold(change.column))?.declaredType !== change.declaredType).map(change => source.columns.find(column => fold(column.name) === fold(change.column))!.name), warnings: [...additionWarnings,
    ...(changedCollations ? ['字段默认排序规则会改变文本比较、唯一键及继承该规则的索引。目标记录和外键不满足最终定义时，整批回滚。'] : []),
    ...(generatedCount ? [`新增 ${generatedCount} 个生成列。SQLite 用目标数据计算公式。请将所需的缺失字段一并选入，引用不存在或约束不满足时整批回滚。`] : []), ...(changedGenerated ? [`修改 ${changedGenerated} 个已有生成列定义。生成方式变化由 SQLite 按目标数据重新计算，转为普通列的字段保留目标原计算值。`] : []), ...(changedNotNull ? ['本批修改显式 NOT NULL 声明；主键隐含规则仍保留，完整复制不得因默认值或冲突策略跳过、替换原NULL。'] : []), ...(checkCopy ? ['本批采用原名重建与最终显式复制，保留准确 CHECK 表达式；全部旧行须满足最终检查，失败整批回滚。'] : []), '本次将在独立事务中完整复制当前全部数据，并逐值核对精度、字节、生成列与真实行身份；不能无损转换时整批回滚。', checkEdits ? '仅修改本批明确选择的字段、顺序、主外键、UNIQUE 及 CHECK 声明；未选原声明、索引、触发器及视图保持。' : uniqueEdits ? '仅修改本批明确选择的字段、顺序、主键、外键及 UNIQUE 声明；其他声明、显式索引、触发器及视图保持。' : foreignKeyEdits ? '仅修改明确选择的目标外键；其他约束、索引、触发器及视图保持。全部具体外键违规行将重新核验，新增违规整批回滚。' : retainedObjectsWarning, sequenceChanged ? '内部验证表在提交前删除；本批自增身份按下方风险明确改变，其他表序列保持原存在性与准确水位。' : '内部验证表仅用于核对移除序号前后及最终数据；自增序列保持原存在性与准确水位。', ...(columnOrder ? ['实际列顺序改变会影响 SELECT * 与未列出字段名的 INSERT 的位置语义；请核对应用、视图和触发器。'] : []), ...(uniqueEdits ? ['本批改变 UNIQUE 唯一性及父键语义；全部最终外键必须可完整检查且没有违规。复制固定使用 INSERT OR ABORT，不能因 IGNORE 或 REPLACE 跳过或替换原行。', ...(source.withoutRowid ? ['WITHOUT ROWID 的冗余 UNIQUE 可能与主键合并；最终原生主键及显式索引辅助键方向可能随声明变化，必须共同核对。'] : [])] : []), ...(primaryKeyEdit ? ['本批改变主键、可靠唯一性和父键语义；全部最终外键必须可完整检查且没有违规，不能借旧违规放行新父键。', ...(rowidChanged ? ['新整数主键将成为真实ROWID别名，物理行号可能变化；全部用户字段和精度仍必须逐值保持。'] : []), ...(sequenceChanged ? ['本批改变自增身份；启用或换列按新主键当前最大值初始化，停用移除目标序列，其他表序列保持。'] : [])] : [])] };
}
