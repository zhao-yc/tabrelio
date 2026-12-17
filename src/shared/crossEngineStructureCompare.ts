import { postgresIdentifier, postgresRelationName } from './postgresSql';

export type CrossEngineStructureDefault =
  | { kind: 'number' | 'text' | 'boolean'; value: string }
  | { kind: 'json'; value: string; binary: boolean }
  | { kind: 'timestamp'; value: 'local' | 'instant' | 'utc'; clock: 'transaction' | 'statement'; precision: number }
  | { kind: 'temporal'; type: 'date' | 'local' | 'instant' | 'clock' | 'duration'; value: string }
  | { kind: 'manual' };

export interface CrossEngineStructureColumn {
  name: string;
  type: string;
  position: number;
  nullable: boolean;
  comment: string;
  generated: boolean;
  identity: boolean;
  defaultValue?: CrossEngineStructureDefault;
}

export type CrossEngineStructureColumnChange =
  'source-only' | 'target-only' | 'name' | 'name-conflict' | 'unsupported-type' | 'type' | 'nullable' | 'position' | 'comment' | 'generated' | 'identity' |
  'default' | 'unsupported-default';

export interface CrossEngineStructureColumnDifference {
  source?: CrossEngineStructureColumn;
  target?: CrossEngineStructureColumn;
  expectedName?: string;
  expectedType?: string;
  note?: string;
  changes: CrossEngineStructureColumnChange[];
}

export interface CrossEngineStructureKey {
  name: string;
  columns: string[];
  portable: boolean;
  order?: CrossEngineStructureIndexOrder[];
}

export type CrossEngineStructureIndexOrder = { direction: 'asc' | 'desc'; nullsFirst: boolean };

export interface CrossEngineStructureKeyDifference {
  kind: 'primary' | 'unique' | 'index';
  source?: CrossEngineStructureKey;
  target?: CrossEngineStructureKey;
  expectedColumns?: string[];
  expectedOrder?: CrossEngineStructureIndexOrder[];
  nativeNullOrder?: boolean;
  status: 'same' | 'different' | 'source-only' | 'target-only' | 'manual';
  syncUnavailable?: 'name' | 'fields' | 'foreign-key' | 'limit' | 'descending' | 'definition' | 'dependencies';
}

export type CrossEngineStructureForeignAction = 'NO ACTION' | 'RESTRICT' | 'CASCADE' | 'SET NULL' | 'SET DEFAULT';
export interface CrossEngineStructureForeignKey {
  name: string;
  parent: string;
  columns: string[];
  parentColumns: string[];
  onDelete: CrossEngineStructureForeignAction;
  onUpdate: CrossEngineStructureForeignAction;
  portable: boolean;
  validated?: boolean;
}
export interface CrossEngineStructureForeignDifference {
  source?: CrossEngineStructureForeignKey;
  expected?: CrossEngineStructureForeignKey;
  target?: CrossEngineStructureForeignKey;
  status: CrossEngineStructureKeyDifference['status'];
  reason?: 'parent' | 'old-parent' | 'fields' | 'parent-key' | 'name' | 'definition';
}
export interface CrossEngineStructureCheck {
  name: string;
  expression: string;
  enforced: boolean | null;
  validated?: boolean;
}
export interface CrossEngineStructureCheckDifference {
  source?: CrossEngineStructureCheck;
  expected?: CrossEngineStructureCheck;
  target?: CrossEngineStructureCheck;
  status: CrossEngineStructureKeyDifference['status'];
  reason?: 'definition' | 'fields' | 'name' | 'target';
}
export interface CrossEngineStructureReferencePair {
  source: string;
  target: string;
  fields?: { source: string; target: string }[];
  create?: true;
}

export interface CrossEngineStructureTableComparison {
  source: string;
  target: string;
  sourceComment: string;
  targetComment: string;
  columns: CrossEngineStructureColumnDifference[];
  keys: CrossEngineStructureKeyDifference[];
  foreignKeys?: CrossEngineStructureForeignDifference[];
  checks?: CrossEngineStructureCheckDifference[];
  creation?: { notes: string[] };
  columnOrderIssue?: string;
  plan?: CrossEngineStructurePlan;
}

export interface CrossEngineStructureComparison {
  tables: CrossEngineStructureTableComparison[];
  reportId?: string;
}

export const crossEngineStructureChangeLimit = 32;

type StructureFieldOperation = { id: string; name: string; target: string; copyTable?: true };
type StoredGeneration = { expression: string; key: string; references: string[] };
type StructureCommentOperation = { value: string } & ({ clause: string; comment?: never } | { clause?: never; comment: string });
type StructureTypeOperation = ({ kind: 'widen' } | { kind: 'narrow' } | { kind: 'convert' } |
  { kind: 'enum-members'; members: { before: string[]; labels: string[]; append: boolean; sql?: string[]; rebuildIndexes?: string[] } }) & { clause: string; type: string;
  replacementDefault?: { value?: CrossEngineStructureDefault; literal?: string; retain?: true }; comment?: never };
export type CrossEngineStructureOperation = StructureFieldOperation & (
  | { kind: 'create'; statements: string[]; foreign: string[]; parents: string[]; clause?: never; comment?: never }
  | { kind: 'add'; clause: string; comment?: string; type?: string; charset?: string; enumSql?: string[];
    generation?: StoredGeneration; requires?: string[] }
  | { kind: 'generation'; clause: string; comment?: never; type: string; generation: StoredGeneration;
    before: string; rebuildIndexes?: string[] }
  | { kind: 'rename-column'; from: string; renameSql: string; clause?: never; comment?: never }
  | { kind: 'reorder-columns'; order: string[]; moved: string[]; clauses: string[]; algorithm: 'INPLACE' | 'INSTANT'; clause?: never; comment?: never }
  | { kind: 'drop-column'; clause: string; comment?: never }
  | ({ kind: 'drop-index'; columns: string[]; comment?: never } &
    ({ clause: string; dropIndex?: never } | { clause?: never; dropIndex: string }))
  | ({ kind: 'drop-constraint'; clause: string; comment?: never } &
    ({ constraint: 'foreign'; columns: string[]; parent: string } | { constraint: 'check'; expression: string }))
  | { kind: 'default'; clause: string; value?: CrossEngineStructureDefault; requires?: string[]; comment?: never }
  | { kind: 'nullability'; clause: string; nullable: boolean; comment?: never }
  | StructureTypeOperation
  | ({ kind: 'column-comment' } & StructureCommentOperation)
  | ({ kind: 'table-comment' } & StructureCommentOperation)
  | ({ kind: 'key'; key: CrossEngineStructureKeyDifference['kind']; columns: string[]; requires: string[]; checkNotNull: string[];
    order?: CrossEngineStructureIndexOrder[]; replace?: boolean; comment?: never } &
    ({ clause: string; createIndex?: never; dropIndex?: never } | { clause?: never; createIndex: string; dropIndex?: string }))
  | { kind: 'foreign'; action: 'add' | 'validate' | 'replace'; definition: CrossEngineStructureForeignKey;
    requires: string[]; clause: string; comment?: string; existingSupport?: string[];
    rewireFrom?: CrossEngineStructureForeignKey;
    mysqlReplacement?: { temporaryName: string; finalClause: string };
    support?: { name: string; columns: string[]; clause: string } }
  | { kind: 'check'; action: 'add' | 'replace' | 'enable' | 'validate'; expression: string;
    requires: string[]; clause: string; comment?: string }
);
export function isCrossEngineStructureTypeChange(field: CrossEngineStructureOperation | undefined):
  field is StructureFieldOperation & StructureTypeOperation {
  return field?.kind === 'widen' || field?.kind === 'narrow' || field?.kind === 'convert' || field?.kind === 'enum-members';
}

export function needsCrossEngineStructureValueCheck(field: CrossEngineStructureOperation):
  field is Extract<CrossEngineStructureOperation, { kind: 'narrow' | 'convert' }> {
  return field.kind === 'narrow' || field.kind === 'convert';
}

/** 需要应用内持锁复核的变更，写盘时生成注释版审阅稿。 */
export function crossEngineStructureReviewOnly(selected: readonly string[]) {
  return selected.some(id => /^(?:append-enum|enum-members|generation|narrow|convert|rename-column|reorder-columns|drop-column|drop-index|drop-foreign|drop-check|replace-foreign|rewire-foreign):/.test(id));
}

export const crossEngineStoredGeneration = (operation: CrossEngineStructureOperation) =>
  operation.kind === 'add' || operation.kind === 'generation' ? operation.generation : undefined;

export const crossEngineStructureEnumSql = (field: CrossEngineStructureOperation): readonly string[] =>
  field.kind === 'add' ? field.enumSql ?? [] : field.kind === 'enum-members' ? field.members.sql ?? [] : [];

/** 类型变更会自动重建保留的普通键。已明确另行重建或删除的键按其自身变更核对。 */
export function crossEngineRebuiltIndexes(changes: readonly CrossEngineStructureOperation[]): string[] {
  const explicit = new Set(changes.flatMap(field => field.kind === 'drop-index' || field.kind === 'key' && field.replace ? [field.target] : []));
  const indexes = new Set(changes.flatMap(field => field.kind === 'enum-members' ? field.members.rebuildIndexes ?? [] :
    field.kind === 'generation' ? field.rebuildIndexes ?? [] : []));
  return [...indexes].filter(name => !explicit.has(name));
}

export interface CrossEngineStructurePlan {
  stamp: string;
  confirmation: string;
  tableSql: string;
  mysql: boolean;
  mysqlRenameAlgorithm?: 'INPLACE' | 'NOCOPY';
  fields: CrossEngineStructureOperation[];
  combined?: Record<string, string>;
  references?: CrossEngineStructureReferencePair[];
}

export interface CrossEngineStructureApplyResult {
  created?: true;
  added: number;
  renamedColumns?: number;
  reorderedColumns?: true;
  droppedColumns?: number;
  droppedIndexes?: number;
  droppedForeignKeys?: number;
  droppedChecks?: number;
  changedDefaults: number;
  changedNullability: number;
  widened: number;
  narrowed?: number;
  converted?: number;
  changedEnumMembers?: number;
  changedGenerations?: number;
  changedColumnComments: number;
  changedTableComment: boolean;
  addedKeys: number;
  addedIndexes: number;
  replacedIndexes: number;
  replacedUniqueKeys?: number;
  replacedPrimaryKey?: true;
  addedForeignKeys: number;
  validatedForeignKeys?: number;
  replacedForeignKeys?: number;
  addedChecks?: number;
  changedChecks?: number;
}

export type CrossEngineStructureBatchRow = { tableIndex: number; warnings: number | null } & (
  { stage: 'verified'; changes: CrossEngineStructureApplyResult } |
  { stage: 'not-sent' | 'submitted' | 'rejected' | 'unverified' | 'rolled-back'; changes?: never }
);

export interface CrossEngineStructureBatchResult {
  outcome: 'verified' | 'incomplete' | 'unknown' | 'not-sent' | 'rolled-back';
  tables: CrossEngineStructureBatchRow[];
  stopped?: { tableIndex?: number; reason: string };
}

export const crossEngineStructureCombinationKey = (fields: readonly CrossEngineStructureOperation[]) =>
  fields.map(field => field.id).sort().join('+');

export const crossEngineStructureDependencies = (field: CrossEngineStructureOperation): readonly string[] =>
  field.kind === 'key' || field.kind === 'foreign' || field.kind === 'check' ? field.requires :
    field.kind === 'default' || field.kind === 'add' ? field.requires ?? [] : [];

export type CrossEngineMysqlForeignReplacement = Extract<CrossEngineStructureOperation, { kind: 'foreign' }> &
  { mysqlReplacement: { temporaryName: string; finalClause: string } };

export const isCrossEngineMysqlForeignReplacement = (field: CrossEngineStructureOperation): field is CrossEngineMysqlForeignReplacement =>
  field.kind === 'foreign' && field.mysqlReplacement !== undefined;

/** 待补建的父表必须一同选中。已存在的父表沿用原引用配对即可。 */
export function crossEngineMissingParents(plan: CrossEngineStructurePlan, ids: readonly string[], creating: ReadonlySet<string>): string[] {
  const selected = new Set(ids);
  const parents = plan.fields.filter(field => selected.has(field.id)).flatMap(field =>
    field.kind === 'create' ? field.parents : field.kind === 'foreign' ? [field.definition.parent] : []);
  const canonical = (table: string) => {
    if (plan.mysql) return table.toLowerCase();
    const { schema, name } = postgresRelationName(table);
    return postgresIdentifier(schema) + '.' + postgresIdentifier(name);
  };
  return (plan.references ?? []).filter(reference => reference.create && !creating.has(reference.target) &&
    parents.some(parent => canonical(parent) === canonical(reference.target))).map(reference => reference.target);
}

/** InnoDB 的新增外键需要保留支持键，并避免同条重建表语句同时删建外键。 */
export function crossEngineStructureChangeConflict(plan: CrossEngineStructurePlan, ids: readonly string[]) {
  const changes = plan.fields.filter(field => ids.includes(field.id));
  const computed = changes.flatMap(field => crossEngineStoredGeneration(field)?.references ?? []);
  if (changes.some(field => (isCrossEngineStructureTypeChange(field) || field.kind === 'drop-column') && computed.includes(field.target)))
    return '生成列及其引用字段的类型变更或删除须分次确认';
  if (!plan.mysql) return;
  if (changes.some(field => field.kind === 'generation' && changes.some(other => other.kind === 'column-comment' && other.target === field.target)))
    return '同一张 InnoDB 表的生成列表达式与该列备注需分次确认';
  if (changes.some(field => field.kind === 'rename-column') && changes.some(field => field.kind !== 'rename-column'))
    return '同一张 InnoDB 表的字段改名需与其它结构变更分次确认';
  if (changes.some(field => field.kind === 'drop-column') && changes.some(field => field.kind !== 'drop-column'))
    return '同一张 InnoDB 表的即时删列需与其它结构变更分次确认';
  if (changes.some(field => field.kind === 'reorder-columns') && changes.length > 1)
    return '同一张 InnoDB 表的字段顺序需与其它结构变更分次确认';
  if (changes.some(field => field.kind === 'drop-constraint' && field.constraint === 'foreign') &&
      changes.some(field => field.kind === 'foreign'))
    return '同一张 InnoDB 表的删除外键与新增外键请分次确认';
  const drops = new Set(changes.filter(field => field.kind === 'drop-index').map(field => field.target));
  if (!drops.size) return;
  const conflict = changes.find(field => field.kind === 'foreign' && field.existingSupport?.every(name => drops.has(name)) &&
    !changes.some(other => other.kind === 'key' && field.definition.columns.every((name, position) =>
      name.toLowerCase() === other.columns[position]?.toLowerCase() && other.order?.[position]?.direction !== 'desc')));
  if (conflict) return '请为外键「' + conflict.target + '」保留或补建支持索引';
}

/** PostgreSQL 逐列原位改名；InnoDB 同表的改名合并为一次原生 ALTER。 */
export function crossEngineStructureRenameStatements(plan: CrossEngineStructurePlan, ids: readonly string[]) {
  const renames = plan.fields.flatMap(field => field.kind === 'rename-column' && ids.includes(field.id) ? [field.renameSql] : []);
  if (!plan.mysql || !renames.length) return renames;
  if (!plan.mysqlRenameAlgorithm) throw Error('无法确认 InnoDB 字段原位改名算法');
  return ['ALTER TABLE ' + plan.tableSql + '\n  ' + [...renames, 'ALGORITHM=' + plan.mysqlRenameAlgorithm].join(',\n  ')];
}

/** 预览和执行共用目录生成的 SQL。PostgreSQL 在列变更完成后创建索引。 */
export function crossEngineStructureStatements(plan: CrossEngineStructurePlan, ids: readonly string[],
  { deferColumnRenames = false }: { deferColumnRenames?: boolean } = {}) {
  const selected = new Set(ids);
  const changes = plan.fields.filter(field => selected.has(field.id));
  if (!changes.length || changes.length !== ids.length || changes.length > crossEngineStructureChangeLimit)
    throw Error('请选择仍可同步的字段');
  if (changes.some(field => crossEngineStructureDependencies(field).some(id => !selected.has(id))))
    throw Error('请一并选择依赖的字段或键变更');
  const conflict = crossEngineStructureChangeConflict(plan, ids);
  if (conflict) throw Error(conflict);
  if (changes[0].kind === 'create') return [...changes[0].statements, ...changes[0].foreign];
  if (changes[0].kind === 'reorder-columns') {
    const { clauses, algorithm } = changes[0];
    return ['ALTER TABLE ' + plan.tableSql + '\n  ' + [...clauses, 'ALGORITHM=' + algorithm].join(',\n  ')];
  }
  const renames = crossEngineStructureRenameStatements(plan, ids);
  if (plan.mysql && renames.length) return deferColumnRenames ? [] : renames;
  const lateKeys = new Set(changes.flatMap(field => field.kind === 'key' && field.key === 'unique' && field.createIndex ? [field.id] : []));
  // PostgreSQL 独立唯一索引在扩容和增列后创建，依赖它的本批新外键随后安装。
  const deferred = new Set(changes.filter(field => field.kind === 'foreign' && field.requires.some(id => lateKeys.has(id))));
  const resizeTargets = new Set(changes.filter(isCrossEngineStructureTypeChange).map(field => field.target));
  const newDefaults = new Set(plan.mysql ? [] : changes.filter(field => field.kind === 'default' && resizeTargets.has(field.target)));
  let clauses = changes.flatMap(field => field.clause && !deferred.has(field) && !newDefaults.has(field) ? [field.clause] : []);
  const swaps = changes.filter(isCrossEngineMysqlForeignReplacement);
  if (plan.mysql) {
    const groups = new Map<string, CrossEngineStructureOperation[]>();
    for (const field of changes) {
      if (field.kind === 'foreign') continue;
      const key = field.kind === 'table-comment' || field.kind === 'key' || field.kind === 'drop-index' ||
        field.kind === 'check' || field.kind === 'drop-constraint' ?
        field.id : 'column:' + field.target;
      const group = groups.get(key);
      if (group) group.push(field);
      else groups.set(key, [field]);
    }
    // 同一 InnoDB 字段只出现一次，所选组合来自目标原生列定义。
    clauses = [...groups.values()].map(group => {
      const clause = group.length === 1 ? group[0].clause : plan.combined?.[crossEngineStructureCombinationKey(group)];
      if (!clause) throw Error('无法合并当前选择的字段变更，请重新比较');
      return clause;
    });
    // 保持外键检查开启，复制表时验证存量数据。新建外键的支持索引随同一条 ALTER 提交。
    const foreignKeys = changes.filter(field => field.kind === 'foreign');
    const supports = new Set(foreignKeys.flatMap(field => field.support ? [field.support.clause] : []));
    clauses.push(...supports, ...foreignKeys.map(field => field.clause));
    const algorithm = changes.some(field => isCrossEngineStructureTypeChange(field) || field.kind === 'foreign' || field.kind === 'check' || field.copyTable) ? 'COPY' :
      changes.some(field => ['nullability', 'column-comment', 'table-comment', 'key', 'drop-index', 'drop-constraint'].includes(field.kind) ||
        field.kind === 'default' && field.value?.kind === 'timestamp') ? 'INPLACE' : 'INSTANT';
    clauses.push('ALGORITHM=' + algorithm);
    if (swaps.length) clauses.push('LOCK=SHARED');
  }
  const defaults = plan.mysql ? [] : changes.flatMap(field => isCrossEngineStructureTypeChange(field) && field.replacementDefault ?
    [{ column: postgresIdentifier(field.target), ...field.replacementDefault }] : []);
  const setDefaults = [...defaults.flatMap(({ column, literal }) => literal ? ['ALTER COLUMN ' + column + ' SET DEFAULT ' + literal] : []),
    ...[...newDefaults].map(field => field.clause)];
  // PostgreSQL 会按内部阶段重排同一条 ALTER。旧默认值须在类型转换前移除，新默认值随后安装。
  const enumSql = new Set(changes.flatMap(crossEngineStructureEnumSql));
  return [...enumSql, ...(defaults.length ? ['ALTER TABLE ' + plan.tableSql + '\n  ' +
    defaults.map(({ column }) => 'ALTER COLUMN ' + column + ' DROP DEFAULT').join(',\n  ')] : []),
    ...changes.flatMap(field => (field.kind === 'key' || field.kind === 'drop-index') && field.dropIndex ? [field.dropIndex] : []),
    ...(clauses.length ? ['ALTER TABLE ' + plan.tableSql + '\n  ' + clauses.join(',\n  ')] : []),
    ...(setDefaults.length ? ['ALTER TABLE ' + plan.tableSql + '\n  ' + setDefaults.join(',\n  ')] : []),
    ...changes.flatMap(field => field.comment ? [field.comment] : field.kind === 'key' && field.createIndex ? [field.createIndex] : []),
    ...(deferred.size ? ['ALTER TABLE ' + plan.tableSql + '\n  ' + [...deferred].map(field => field.clause).join(',\n  ')] : []),
    ...(swaps.length ? ['ALTER TABLE ' + plan.tableSql + '\n  ' +
      [...swaps.map(field => field.mysqlReplacement.finalClause), 'ALGORITHM=COPY', 'LOCK=SHARED'].join(',\n  ')] : []),
    ...(deferColumnRenames ? [] : renames)];
}
