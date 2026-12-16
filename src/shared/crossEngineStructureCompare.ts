export interface CrossEngineStructureColumn {
  name: string;
  type: string;
  position: number;
  nullable: boolean;
  comment: string;
  generated: boolean;
  identity: boolean;
}

export type CrossEngineStructureColumnChange =
  'source-only' | 'target-only' | 'name-conflict' | 'unsupported-type' | 'type' | 'nullable' | 'position' | 'comment' | 'generated' | 'identity';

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
}

export interface CrossEngineStructureComparison {
  tables: CrossEngineStructureTableComparison[];
}
