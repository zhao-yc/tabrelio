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

export const crossEngineStructureColumnLimit = 32;

export type CrossEngineStructureOperation =
  | { kind: 'add'; name: string; target: string; clause: string; comment?: string }
  | { kind: 'default'; name: string; target: string; clause: string; value?: CrossEngineStructureDefault; comment?: never };

export interface CrossEngineStructurePlan {
  stamp: string;
  confirmation: string;
  tableSql: string;
  instant: boolean;
  fields: CrossEngineStructureOperation[];
}

export interface CrossEngineStructureApplyResult {
  added: number;
  changedDefaults: number;
}

/** 预览和执行共用目录生成的片段，并按来源字段顺序合并为一条 ALTER。 */
export function crossEngineStructureStatements(plan: CrossEngineStructurePlan, fields: readonly string[]) {
  const selected = new Set(fields);
  const changes = plan.fields.filter(field => selected.has(field.name));
  if (!changes.length || changes.length !== fields.length || changes.length > crossEngineStructureColumnLimit)
    throw Error('请选择仍可同步的字段');
  return ['ALTER TABLE ' + plan.tableSql + '\n  ' +
    changes.map(field => field.clause).join(',\n  ') + (plan.instant ? ',\n  ALGORITHM=INSTANT' : ''),
  ...changes.flatMap(field => field.comment ? [field.comment] : [])];
}
