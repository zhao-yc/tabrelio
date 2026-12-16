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
  addition?: CrossEngineStructureAddition;
}

export interface CrossEngineStructureComparison {
  tables: CrossEngineStructureTableComparison[];
}

export const crossEngineStructureColumnLimit = 32;

export interface CrossEngineStructureAddition {
  stamp: string;
  confirmation: string;
  tableSql: string;
  instant: boolean;
  fields: { name: string; target: string; clause: string; comment?: string }[];
}

/** 预览和执行共用目录生成的片段，并始终按来源字段顺序追加。 */
export function crossEngineStructureStatements(plan: CrossEngineStructureAddition, fields: readonly string[]) {
  const selected = new Set(fields);
  const additions = plan.fields.filter(field => selected.has(field.name));
  if (!additions.length || additions.length !== fields.length || additions.length > crossEngineStructureColumnLimit)
    throw Error('请选择仍可追加的字段');
  return ['ALTER TABLE ' + plan.tableSql + '\n  ' +
    additions.map(field => field.clause).join(',\n  ') + (plan.instant ? ',\n  ALGORITHM=INSTANT' : ''),
  ...additions.flatMap(field => field.comment ? [field.comment] : [])];
}
