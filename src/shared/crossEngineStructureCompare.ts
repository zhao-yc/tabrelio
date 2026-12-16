export type CrossEngineStructureDefault =
  | { kind: 'number' | 'text' | 'boolean'; value: string }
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
  'source-only' | 'target-only' | 'name-conflict' | 'unsupported-type' | 'type' | 'nullable' | 'position' | 'comment' | 'generated' | 'identity' |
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
  syncUnavailable?: 'name' | 'fields' | 'foreign-key' | 'limit' | 'descending' | 'definition';
}

export interface CrossEngineStructureTableComparison {
  source: string;
  target: string;
  sourceComment: string;
  targetComment: string;
  columns: CrossEngineStructureColumnDifference[];
  keys: CrossEngineStructureKeyDifference[];
  plan?: CrossEngineStructurePlan;
}

export interface CrossEngineStructureComparison {
  tables: CrossEngineStructureTableComparison[];
}

export const crossEngineStructureChangeLimit = 32;

type StructureFieldOperation = { id: string; name: string; target: string };
type StructureCommentOperation = { value: string } & ({ clause: string; comment?: never } | { clause?: never; comment: string });
export type CrossEngineStructureOperation = StructureFieldOperation & (
  | { kind: 'add'; clause: string; comment?: string; type?: string; charset?: string }
  | { kind: 'default'; clause: string; value?: CrossEngineStructureDefault; comment?: never }
  | { kind: 'nullability'; clause: string; nullable: boolean; comment?: never }
  | { kind: 'widen'; clause: string; type: string; comment?: never }
  | ({ kind: 'column-comment' } & StructureCommentOperation)
  | ({ kind: 'table-comment' } & StructureCommentOperation)
  | ({ kind: 'key'; key: CrossEngineStructureKeyDifference['kind']; columns: string[]; requires: string[]; checkNotNull: string[];
    order?: CrossEngineStructureIndexOrder[]; replace?: boolean; comment?: never } &
    ({ clause: string; createIndex?: never; dropIndex?: never } | { clause?: never; createIndex: string; dropIndex?: string }))
);
export type CrossEngineStructureKeyOperation = Extract<CrossEngineStructureOperation, { kind: 'key' }>;

export interface CrossEngineStructurePlan {
  stamp: string;
  confirmation: string;
  tableSql: string;
  mysql: boolean;
  fields: CrossEngineStructureOperation[];
  combined?: Record<string, string>;
}

export interface CrossEngineStructureApplyResult {
  added: number;
  changedDefaults: number;
  changedNullability: number;
  widened: number;
  changedColumnComments: number;
  changedTableComment: boolean;
  addedKeys: number;
  addedIndexes: number;
  replacedIndexes: number;
}

export const crossEngineStructureCombinationKey = (fields: readonly CrossEngineStructureOperation[]) =>
  fields.map(field => field.id).sort().join('+');

/** 预览和执行共用目录生成的 SQL。PostgreSQL 在列变更完成后创建索引。 */
export function crossEngineStructureStatements(plan: CrossEngineStructurePlan, ids: readonly string[]) {
  const selected = new Set(ids);
  const changes = plan.fields.filter(field => selected.has(field.id));
  if (!changes.length || changes.length !== ids.length || changes.length > crossEngineStructureChangeLimit)
    throw Error('请选择仍可同步的字段');
  if (changes.some(field => field.kind === 'key' && field.requires.some(id => !selected.has(id))))
    throw Error('同步键前须一并选择依赖的补列或扩容');
  let clauses = changes.flatMap(field => field.clause ? [field.clause] : []);
  if (plan.mysql) {
    const groups = new Map<string, CrossEngineStructureOperation[]>();
    for (const field of changes) {
      const key = field.kind === 'table-comment' || field.kind === 'key' ? field.id : 'column:' + field.target;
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
    const algorithm = changes.some(field => field.kind === 'widen') ? 'COPY' :
      changes.some(field => ['nullability', 'column-comment', 'table-comment', 'key'].includes(field.kind)) ? 'INPLACE' : 'INSTANT';
    clauses.push('ALGORITHM=' + algorithm);
  }
  return [...changes.flatMap(field => field.kind === 'key' && field.dropIndex ? [field.dropIndex] : []),
    ...(clauses.length ? ['ALTER TABLE ' + plan.tableSql + '\n  ' + clauses.join(',\n  ')] : []),
    ...changes.flatMap(field => field.comment ? [field.comment] : field.kind === 'key' && field.createIndex ? [field.createIndex] : [])];
}
