import { z } from 'zod';
import type { TaskRecord } from './contracts';
import type { CrossEngineStructureBatchResult } from './crossEngineStructureCompare';
import { schemaCompareLimits, schemaCompareScopeSchema, schemaCompareTargetSchema } from './schemaCompare';
import { batchPairLimit } from './dataCompareBatch';
import { postgresStructureSelectionLimit, type PostgresStructureBatchApplyInput, type PostgresStructureSyncApplyInput } from './postgresStructureCompare';
import type { PostgresViewBatchApplyInput, PostgresViewSyncApplyInput } from './postgresViewCompare';
import type { PostgresTableOutcome } from './postgresTable';
import type { CrossEngineStructureBatchApplyInput } from './postgresMysqlTransfer';
import { postgresIdentifier, postgresRelationName } from './postgresSql';
import { sqliteStructureSyncCommands, sqliteStructureSyncObjectLimit } from './sqliteStructureSync';

const name = schemaCompareTargetSchema.shape.table;
const mysqlStage = z.enum(['not-sent', 'submitted', 'verified', 'rejected', 'unverified']);
const stage = z.enum([...mysqlStage.options, 'pending', 'not-committed', 'rolled-back']);
const relation = z.string().min(1).max(1026).refine(value => !value.includes('\0'));
const database = z.string().min(1).max(200).refine(value => !value.includes('\0'));
const facts = {
  table: relation,
  stage,
  selected: z.number().int().min(1).max(postgresStructureSelectionLimit),
  verified: z.number().int().min(0).max(postgresStructureSelectionLimit),
  warnings: z.number().int().nonnegative().nullable(),
};
const coherent = ({ stage, verified, selected, warnings }: z.infer<z.ZodObject<typeof facts>>) =>
  verified <= selected && (stage === 'verified' ? verified === selected
    : stage === 'unverified' || (verified === 0 && warnings === null));
const progressTable = z.object({ ...facts, table: name, stage: mysqlStage, source: schemaCompareTargetSchema }).strict()
  .refine(value => coherent(value) && value.selected <= schemaCompareLimits.selections);
const connection = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const tableReceipt = z.object({ ...facts, source: z.object({ connection, database, table: relation.optional() }).strict().optional(),
  kind: z.enum(['view', 'trigger']).optional(), create: z.literal(true).optional() }).strict().refine(coherent);
const uniqueTables = ({ tables }: { tables: readonly { table: string }[] }) =>
  new Set(tables.map(({ table }) => table.toLowerCase())).size === tables.length;

/** 引擎内部事件只带这批已绑定的表与确认事实。主进程另核对原任务和库。 */
const schemaCompareProgress = z.object({
  target: schemaCompareScopeSchema, tables: z.array(progressTable).min(1).max(schemaCompareLimits.snapshots), finished: z.boolean(),
}).strict();
const crossEngineProgressTable = z.object({ ...facts, table: name, stage: mysqlStage,
  source: schemaCompareScopeSchema.extend({ table: relation }) }).strict().refine(coherent);
export const structureSyncProgressSchema = z.union([schemaCompareProgress, schemaCompareProgress.extend({
  crossEngine: z.literal(true), tables: z.array(crossEngineProgressTable).min(2).max(batchPairLimit),
})]).refine(uniqueTables).refine(value => !value.finished || value.tables.every(table => table.stage !== 'submitted'));
export type StructureSyncProgress = z.infer<typeof structureSyncProgressSchema>;

const atomicStages = {
  pending: 'pending', verified: 'verified', unknown: 'unverified', 'not-committed': 'not-committed', 'rolled-back': 'rolled-back',
  incomplete: undefined, 'not-sent': 'not-sent',
} as const;

/** 持久化回执记录显示名及数量，不保存差异定义、说明原文或预览能力。 */
export const structureSyncReceiptSchema = z.object({
  mode: z.enum(['single', 'batch']), viewSync: z.literal(true).optional(), crossEngine: z.literal(true).optional(), sqliteWriter: z.enum(sqliteStructureSyncCommands).optional(),
  target: z.object({ connection, database, dialect: z.enum(['mysql', 'mariadb', 'postgresql', 'sqlite']), table: relation.optional() }).strict(),
  planned: z.number().int().min(1).max(sqliteStructureSyncObjectLimit),
  outcome: z.enum(['pending', 'verified', 'incomplete', 'unknown', 'not-sent', 'not-committed', 'rolled-back']),
  tables: z.array(tableReceipt).max(sqliteStructureSyncObjectLimit),
}).strict().refine(receipt => {
  const single = receipt.mode === 'single';
  if (single ? receipt.planned !== 1 || !receipt.target.table || receipt.tables.some(table => table.table !== receipt.target.table) : receipt.target.table)
    return false;
  if (receipt.crossEngine && (single || receipt.planned < 2 || receipt.planned > batchPairLimit || receipt.viewSync || receipt.target.dialect === 'sqlite' ||
      receipt.tables.length !== receipt.planned || receipt.tables.some(table => table.kind || table.create && table.selected !== 1))) return false;
  if (receipt.target.dialect === 'sqlite') {
    const expected = atomicStages[receipt.outcome];
    const keys = receipt.tables.map(({ kind, table }) => (kind === 'trigger' ? 'trigger' : 'relation') + '\0' +
      table.replace(/[A-Z]/g, char => char.toLowerCase()));
    return !!receipt.sqliteWriter && !receipt.viewSync && receipt.target.database === 'main' && receipt.outcome !== 'not-committed' &&
      !!expected && receipt.tables.length === receipt.planned && new Set(keys).size === keys.length &&
      receipt.tables.every(table => table.stage === expected && table.warnings === null && table.selected === 1 &&
        (!table.source || table.source.database === 'main') && (expected === 'verified' || table.verified === 0));
  }
  if (receipt.sqliteWriter || receipt.tables.some(table => !table.source?.table)) return false;
  if (receipt.target.dialect === 'postgresql') {
    const expected = atomicStages[receipt.outcome];
    return !!expected && receipt.outcome !== 'not-sent' && receipt.planned <= batchPairLimit && receipt.tables.length === receipt.planned &&
      new Set(receipt.tables.map(table => table.table)).size === receipt.tables.length &&
      receipt.tables.every(table => table.stage === expected && table.warnings === null && table.kind !== 'trigger' &&
        (expected === 'verified' || table.verified === 0) && (!receipt.viewSync || table.kind === 'view'));
  }
  return !receipt.viewSync && (single || receipt.planned > 1) && receipt.planned <= (receipt.crossEngine ? batchPairLimit : schemaCompareLimits.snapshots) &&
    uniqueTables(receipt) && (!receipt.tables.length || receipt.tables.length === receipt.planned) &&
    receipt.outcome !== 'not-committed' && receipt.outcome !== 'rolled-back' &&
    receipt.tables.every(table => !table.kind && (!table.create || receipt.crossEngine) && mysqlStage.safeParse(table.stage).success && table.selected <= schemaCompareLimits.selections) &&
    (receipt.outcome === 'pending' || receipt.tables.every(table => table.stage !== 'submitted')) &&
    (receipt.outcome !== 'verified' || receipt.tables.length === receipt.planned && receipt.tables.every(table => table.stage === 'verified')) &&
    (receipt.outcome !== 'not-sent' || receipt.tables.every(table => table.stage === 'not-sent'));
});
export type StructureSyncReceipt = z.infer<typeof structureSyncReceiptSchema>;

export const structureSyncReceiptZh = {
  title: '结构同步', detail: '查看结构同步回执', target: '目标', source: '来源', table: '目标对象', state: '执行状态',
  changes: '已核验变更', warnings: '警告数', unavailable: '—',
  view: '视图', trigger: '触发器', create: '补建',
  pending: '正在同步并核对结构', verified: '结构同步已回读核验', incomplete: '结构同步未全部核验，请查看逐表结果',
  unknown: '结构同步结果待核对，请重新比较目标', 'not-sent': '结构同步尚未发送',
  'not-committed': '目标事务未提交', 'rolled-back': '目标事务已回滚',
  stages: { 'not-sent': '未发送', submitted: '已发送，待核对', verified: '已回读核验', rejected: '服务器已拒绝',
    unverified: '结果待核对', pending: '事务待结算', 'not-committed': '未提交', 'rolled-back': '已回滚' },
} as const;

const postgresStructureCommands = [
  'postgres.structureCompare.apply', 'postgres.structureCompare.batch.apply',
  'postgres.structureCompare.view.apply', 'postgres.structureCompare.view.batch.apply',
] as const;
export type PostgresStructureSyncCommand = typeof postgresStructureCommands[number];
export type PostgresStructureApplyInput = PostgresStructureSyncApplyInput | PostgresStructureBatchApplyInput | PostgresViewSyncApplyInput | PostgresViewBatchApplyInput;
export function isPostgresStructureSyncCommand(command: string): command is PostgresStructureSyncCommand {
  return postgresStructureCommands.some(value => value === command);
}

export function structureSyncTaskKind(receipt: StructureSyncReceipt) {
  if (receipt.sqliteWriter) return receipt.sqliteWriter;
  if (receipt.crossEngine) return 'mysql.dataTransfer.crossApplyStructureBatch';
  if (receipt.target.dialect === 'postgresql') return receipt.viewSync
    ? receipt.mode === 'single' ? 'postgres.structureCompare.view.apply' : 'postgres.structureCompare.view.batch.apply'
    : receipt.mode === 'single' ? 'postgres.structureCompare.apply' : 'postgres.structureCompare.batch.apply';
  return receipt.mode === 'single' ? 'schema.compareApply' : 'schema.compareBatchApply';
}

/** 双端范围与选择数来自原始请求。持久回执只记录对象、数量和状态。 */
export function createCrossEngineStructureReceipt(input: CrossEngineStructureBatchApplyInput, sourceName: string,
  target: StructureSyncReceipt['target']): StructureSyncReceipt {
  const tables = [...input.selections].sort((a, b) => a.tableIndex - b.tableIndex).map(selection => {
    const pair = input.tables[selection.tableIndex];
    return { table: pair.target, source: { connection: sourceName, database: input.source.database, table: pair.source },
      stage: target.dialect === 'postgresql' ? 'pending' : 'not-sent', selected: selection.selected.length, verified: 0, warnings: null,
      ...('create' in pair && pair.create ? { create: true } : {}) };
  });
  return structureSyncReceiptSchema.parse({ outcome: 'pending', mode: 'batch', crossEngine: true, planned: tables.length, target, tables });
}

export function settleCrossEngineStructureReceipt(receipt: StructureSyncReceipt, result: CrossEngineStructureBatchResult): StructureSyncReceipt {
  if (!receipt.crossEngine || receipt.outcome !== 'pending' || result.tables.length !== receipt.planned) return receipt;
  if (receipt.target.dialect === 'postgresql') return settlePostgresStructureReceipt(receipt,
    result.outcome === 'verified' ? 'committed' : result.outcome === 'rolled-back' ? 'rolledBack' : result.outcome === 'not-sent' ? 'notSent' : 'unknown');
  const tables = receipt.tables.map((table, index) => {
    const row = result.tables[index];
    const stage = row.stage === 'submitted' || row.stage === 'rolled-back' ? 'unverified' : row.stage;
    return { ...table, stage, verified: stage === 'verified' ? table.selected : 0,
      warnings: stage === 'verified' || stage === 'unverified' ? row.warnings : null };
  });
  const parsed = structureSyncReceiptSchema.safeParse({ ...receipt, tables, outcome: result.outcome });
  return parsed.success ? parsed.data : settleStructureSyncReceipt(receipt, 'lost');
}

export function structureSyncTaskStatus(receipt: StructureSyncReceipt, status: TaskRecord['status']): TaskRecord['status'] {
  if (receipt.outcome === 'verified') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return receipt.outcome === 'pending' ? 'running' : 'failed';
}

/** 丢失终态时，晚到或未送达的发送事件无法证明其余 DDL 未执行。 */
export function settleStructureSyncReceipt(receipt: StructureSyncReceipt, delivery: 'finished' | 'lost' | 'not-sent'): StructureSyncReceipt {
  if (receipt.outcome !== 'pending') return receipt;
  if (receipt.target.dialect === 'postgresql') return settlePostgresStructureReceipt(receipt, delivery === 'not-sent' ? 'notSent' : 'unknown');
  if (receipt.target.dialect === 'sqlite') return settleSqliteStructureReceipt(receipt, delivery === 'not-sent' ? 'not-sent' : 'unknown');
  const tables = receipt.tables.map(table => table.stage === 'submitted' || delivery === 'lost' && table.stage === 'not-sent'
    ? { ...table, stage: 'unverified' as const } : table);
  const outcome = tables.length === receipt.planned && tables.every(table => table.stage === 'verified') ? 'verified'
    : delivery === 'lost' ? 'unknown' : tables.every(table => table.stage === 'not-sent') ? 'not-sent' : 'incomplete';
  return { ...receipt, tables, outcome };
}

/** 执行前登记请求的配对和选择数，建立原事务的核对范围。 */
export function createPostgresStructureReceipt(command: PostgresStructureSyncCommand, input: PostgresStructureApplyInput,
  sourceConnection: string, targetConnection: string): StructureSyncReceipt {
  const qualified = (value: string) => {
    const { schema, name } = postgresRelationName(value);
    return postgresIdentifier(schema) + '.' + postgresIdentifier(name);
  };
  const target = { connection: targetConnection, database: input.target.database, dialect: 'postgresql' };
  const object = (source: string, target: string, selected: number, kind?: 'view', create?: boolean) => ({
    table: qualified(target), source: { connection: sourceConnection, database: input.source.database, table: qualified(source) },
    selected, verified: 0, warnings: null, stage: 'pending', kind, ...(create ? { create: true } : {}),
  });
  const viewSync = command === 'postgres.structureCompare.view.apply' || command === 'postgres.structureCompare.view.batch.apply';
  if ('tables' in input) {
    const tables = [
      ...input.tables.map(pair => object(pair.source, pair.target, pair.selected.length)),
      ...(input.createTables ?? []).map(pair => object(pair.source, pair.target, 1, undefined, true)),
      ...(input.views ?? []).map(pair => object(pair.source, pair.target, pair.selected.length, 'view', pair.create)),
    ];
    return structureSyncReceiptSchema.parse({ outcome: 'pending', mode: 'batch', planned: tables.length, target, tables });
  }
  if ('views' in input) return structureSyncReceiptSchema.parse({ outcome: 'pending', mode: 'batch', viewSync: true,
    planned: input.views.length, target, tables: input.views.map(pair => object(pair.source, pair.target, 1, 'view', true)),
  });
  return structureSyncReceiptSchema.parse({
    outcome: 'pending', mode: 'single', ...(viewSync ? { viewSync: true } : {}), planned: 1, target: { ...target, table: qualified(input.target.table) },
    tables: [object(input.source.table, input.target.table, input.selected.length, viewSync ? 'view' : undefined, 'create' in input && input.create)],
  });
}

/** 结构比较先核对整批结果再发送 COMMIT。只有原事务确认提交才把所选差异记为已核验。 */
export function settlePostgresStructureReceipt(receipt: StructureSyncReceipt, result: PostgresTableOutcome['outcome']): StructureSyncReceipt {
  if (receipt.target.dialect !== 'postgresql' || receipt.outcome !== 'pending') return receipt;
  const outcomes = { committed: 'verified', rolledBack: 'rolled-back', notSent: 'not-committed', unknown: 'unknown' } as const;
  const outcome = outcomes[result];
  return { ...receipt, outcome, tables: receipt.tables.map(table =>
    ({ ...table, stage: atomicStages[outcome], verified: outcome === 'verified' ? table.selected : 0 })) };
}

/** SQLite 的对象结论来自原写事务 ACK。逐项摘要不使用语句数量冒充变更数。 */
export function settleSqliteStructureReceipt(receipt: StructureSyncReceipt,
  result: 'committed' | 'rolled-back' | 'not-sent' | 'unknown'): StructureSyncReceipt {
  if (receipt.target.dialect !== 'sqlite' || receipt.outcome !== 'pending') return receipt;
  const outcome = result === 'committed' ? 'verified' : result;
  return { ...receipt, outcome, tables: receipt.tables.map(table =>
    ({ ...table, stage: atomicStages[outcome], verified: result === 'committed' ? 1 : 0 })) };
}

/** 原计划固定后，只接受同一顺序和身份的结果，不让旧进度擦掉已核验事实。 */
export function mergeStructureSyncProgress(receipt: StructureSyncReceipt, progress: StructureSyncProgress,
  displayName: (connectionId: string) => string): StructureSyncReceipt | undefined {
  if (receipt.outcome !== 'pending' || progress.target.database !== receipt.target.database || progress.tables.length !== receipt.planned ||
      !!receipt.crossEngine !== ('crossEngine' in progress)) return;
  const tables = progress.tables.map(({ source, ...table }, index) => {
    const previous = receipt.tables[index];
    if (!previous) return { ...table, source: { connection: displayName(source.connectionId), database: source.database, table: source.table } };
    if (previous.table !== table.table || previous.selected !== table.selected || previous.source?.database !== source.database ||
      previous.source.table !== source.table) return;
    if (previous.stage === 'verified' || previous.stage === 'rejected' || previous.stage === 'unverified') return previous;
    if (previous.stage === 'submitted' && table.stage === 'not-sent') return previous;
    return { ...table, source: previous.source, ...(previous.create ? { create: true } : {}) };
  });
  const parsed = structureSyncReceiptSchema.safeParse({ ...receipt, tables });
  if (parsed.success) return progress.finished ? settleStructureSyncReceipt(parsed.data, 'finished') : parsed.data;
}

/** 重启恢复已核验表及确切拒绝，其余在途表标为待核对。 */
export function recoverStructureSyncTask(task: TaskRecord): TaskRecord {
  const { structureSyncReceipt: _old, errors: _errors, ...safe } = task;
  const parsed = structureSyncReceiptSchema.safeParse(task.structureSyncReceipt);
  if (!parsed.success || structureSyncTaskKind(parsed.data) !== task.kind) return { ...safe, status: 'failed', progress: 0,
    message: structureSyncReceiptZh.unknown, finishedAt: safe.finishedAt ?? new Date().toISOString() };
  const receipt = settleStructureSyncReceipt(parsed.data, 'lost');
  return { ...safe, structureSyncReceipt: receipt, status: structureSyncTaskStatus(receipt, task.status),
    progress: receipt.outcome === 'verified' ? 100 : 0, message: structureSyncReceiptZh[receipt.outcome],
    finishedAt: safe.finishedAt ?? new Date().toISOString() };
}
