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
}

export interface CrossEngineStructureKeyDifference {
  kind: 'primary' | 'unique';
  source?: CrossEngineStructureKey;
  target?: CrossEngineStructureKey;
  expectedColumns?: string[];
  status: 'same' | 'different' | 'source-only' | 'target-only' | 'manual';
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

type StructureFieldOperation = { id: string; name: string; target: string; clause: string };
export type CrossEngineStructureOperation = StructureFieldOperation & (
  | { kind: 'add'; comment?: string }
  | { kind: 'default'; value?: CrossEngineStructureDefault; comment?: never }
  | { kind: 'nullability'; nullable: boolean; withDefault?: string; comment?: never }
  | { kind: 'widen'; type: string; comment?: never }
);

export interface CrossEngineStructurePlan {
  stamp: string;
  confirmation: string;
  tableSql: string;
  mysql: boolean;
  fields: CrossEngineStructureOperation[];
}

export interface CrossEngineStructureApplyResult {
  added: number;
  changedDefaults: number;
  changedNullability: number;
  widened: number;
}

/** 预览和执行共用目录生成的片段，并按来源字段顺序合并为一条 ALTER。 */
export function crossEngineStructureStatements(plan: CrossEngineStructurePlan, ids: readonly string[]) {
  const selected = new Set(ids);
  const changes = plan.fields.filter(field => selected.has(field.id));
  if (!changes.length || changes.length !== ids.length || changes.length > crossEngineStructureChangeLimit)
    throw Error('请选择仍可同步的字段');
  const defaults = new Set(changes.filter(field => field.kind === 'default').map(field => field.target));
  const combined = new Map<string, string>();
  for (const field of changes) {
    if (field.kind === 'nullability' && field.withDefault && defaults.has(field.target)) combined.set(field.target, field.withDefault);
  }
  // InnoDB 重述可空性时需在同一字段定义内携带所选默认值，避免两项操作互相覆盖。
  const clauses = changes.flatMap(field => {
    const joint = combined.get(field.target);
    return joint ? field.kind === 'default' ? [] : [joint] : [field.clause];
  });
  if (plan.mysql) {
    const algorithm = changes.some(field => field.kind === 'widen') ? 'COPY' :
      changes.some(field => field.kind === 'nullability') ? 'INPLACE' : 'INSTANT';
    clauses.push('ALGORITHM=' + algorithm);
  }
  return ['ALTER TABLE ' + plan.tableSql + '\n  ' + clauses.join(',\n  '),
    ...changes.flatMap(field => field.comment ? [field.comment] : [])];
}
