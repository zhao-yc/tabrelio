import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { mysqlDataTransferLimits, mysqlDataTransferTableModes, type MysqlDataTransferResult } from './mysqlDataTransfer';
import type { PostgresMysqlTransferResult } from './postgresMysqlTransfer';
import type { PostgresTableTransferOutcome, PostgresTransferObjectResult } from './postgresTableTransfer';

const name = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const count = z.number().int().nonnegative();
const endpoint = z.object({ connection: name, database: name, dialect: z.enum(['mysql', 'mariadb', 'postgresql', 'sqlite']) }).strict();
const mysqlTransferDataOutcomeSchema = z.enum(['not-requested', 'not-sent', 'rolled-back', 'committed', 'unknown']);
const structure = z.enum(['pending', 'submitted', 'created', 'existing', 'updated']);
const verification = z.enum(['pending', 'submitted', 'verified']);

/** 只保存已登记的两端显示名称、引擎确认的对象状态与计数，排除 SQL、映射和驱动错误。 */
export const dataTransferReceiptSchema = z.object({
  kind: z.enum(['mysql-family', 'cross-engine', 'postgresql-single', 'postgresql-batch', 'sqlite']), source: endpoint, target: endpoint,
  outcome: z.enum(['pending', 'completed', 'incomplete', 'unknown', 'rolled-back', 'not-published', 'published-unverified', 'not-sent', 'not-committed']),
  dataOutcome: mysqlTransferDataOutcomeSchema.optional(),
  tables: z.array(z.object({ name, sourceName: name.optional(), kind: z.literal('view').optional(),
    content: z.enum(mysqlDataTransferTableModes).optional(), structure, rows: count.nullable(),
    replacedRows: count.optional(), matchedRows: count.optional(), insertedRows: count.optional(), skippedSourceRows: count.optional(),
    foreignKeys: verification.optional(),
  }).strict()).max(mysqlDataTransferLimits.tables),
  triggers: z.array(z.object({ name, table: name, status: verification }).strict()).max(1024).optional(),
}).strict().refine(receipt => {
  const sourcePostgres = receipt.source.dialect === 'postgresql', targetPostgres = receipt.target.dialect === 'postgresql';
  const sourceSqlite = receipt.source.dialect === 'sqlite', targetSqlite = receipt.target.dialect === 'sqlite';
  const mysqlFamily = receipt.kind === 'mysql-family';
  const sqlite = receipt.kind === 'sqlite';
  const postgres = receipt.kind === 'postgresql-single' || receipt.kind === 'postgresql-batch';
  const dialectsMatch = sqlite ? sourceSqlite && targetSqlite && receipt.source.database === 'main' && receipt.target.database === 'main'
    : !sourceSqlite && !targetSqlite && (postgres ? sourcePostgres && targetPostgres : mysqlFamily ? !sourcePostgres && !targetPostgres : sourcePostgres !== targetPostgres);
  return dialectsMatch && (mysqlFamily || !receipt.dataOutcome) && (mysqlFamily || sqlite || !receipt.triggers) &&
    (receipt.outcome !== 'pending' || !receipt.tables.length && !receipt.triggers && !receipt.dataOutcome) &&
    (sqlite || receipt.outcome !== 'completed' || receipt.tables.length > 0) &&
    (receipt.outcome !== 'not-committed' || postgres) &&
    (!postgres && !sqlite || receipt.outcome === 'completed' || !receipt.tables.length) &&
    (receipt.kind !== 'postgresql-single' || receipt.tables.length <= 1 && !receipt.tables[0]?.kind) &&
    new Set(receipt.tables.map(item => item.name)).size === receipt.tables.length &&
    (sqlite || receipt.tables.every(({ rows, replacedRows, matchedRows, insertedRows, skippedSourceRows }) =>
      Math.max(rows ?? 0, replacedRows ?? 0, matchedRows ?? 0, insertedRows ?? 0, skippedSourceRows ?? 0) <= mysqlDataTransferLimits.rows)) &&
    (!receipt.triggers || receipt.triggers.every(item => receipt.tables.some(table => table.name === item.table && !table.kind))) &&
    (receipt.kind !== 'mysql-family' || !receipt.dataOutcome || receipt.dataOutcome === 'committed' || receipt.tables.every(table => table.rows === null));
}, '数据传输回执的对象或提交状态无效');

export type DataTransferReceipt = z.infer<typeof dataTransferReceiptSchema>;
export type DataTransferObjects = Pick<DataTransferReceipt, 'tables' | 'triggers'>;
export type MysqlTransferDataOutcome = z.infer<typeof mysqlTransferDataOutcomeSchema>;
const transferCommands = {
  'mysql-family': 'mysql.dataTransfer.apply', 'cross-engine': 'mysql.dataTransfer.crossApply',
  'postgresql-single': 'postgres.tableTransfer.apply', 'postgresql-batch': 'postgres.tableTransfer.batch.apply',
  sqlite: 'sqlite.tableCreate.apply',
} as const satisfies Record<DataTransferReceipt['kind'], string>;
export type DataTransferApplyCommand = typeof transferCommands[keyof typeof transferCommands];
export function isDataTransferApplyCommand(command: string): command is DataTransferApplyCommand {
  return Object.values(transferCommands).some(value => value === command);
}

export const dataTransferReceiptZh = {
  title: '数据传输', detail: '查看传输回执', table: '目标对象', structure: '结构状态', rows: '已提交行数',
  matched: '匹配写入', inserted: '插入', replaced: '替换删除', skipped: '跳过', keys: '外键', triggers: '触发器',
  none: '—', view: '视图', source: '来源', target: '目标',
  pending: '正在执行数据传输', completed: '数据传输已完成', incomplete: '数据传输未完成，请核对逐项结果',
  unknown: '数据传输结果待核对，请检查目标库', 'rolled-back': '目标事务已回滚', 'not-published': '新表尚未发布',
  'published-unverified': '目标表已发布，回读待核对', 'not-sent': '数据传输尚未发送', 'not-committed': '目标事务未提交',
  data: { 'not-requested': '仅传输结构', 'not-sent': '数据写入尚未发送', 'rolled-back': '数据事务已确认回滚',
    committed: '数据事务已确认提交', unknown: '数据事务结果待核对' },
  structures: { pending: '待处理', submitted: '已发送，待核对', created: '已确认创建', existing: '已有对象', updated: '已确认更新' },
  verification: { pending: '待处理', submitted: '已发送，待核对', verified: '已验证' },
} as const;

export function dataTransferReceiptTaskKind(receipt: DataTransferReceipt): DataTransferApplyCommand {
  return transferCommands[receipt.kind];
}

export function dataTransferTaskStatus(receipt: DataTransferReceipt, status: TaskRecord['status']): TaskRecord['status'] {
  if (receipt.outcome === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return receipt.outcome === 'pending' ? 'running' : 'failed';
}

/** SQLite 的事务终态取自原生事实。逐表计数无法校验时仍保留真实提交确认。 */
export function settleSqliteTransferReceipt(receipt: DataTransferReceipt, outcome: 'committed' | 'rolled-back' | 'not-sent' | 'unknown',
  objects?: DataTransferObjects): DataTransferReceipt {
  const terminal = outcome === 'committed' ? 'completed' : outcome;
  const parsed = dataTransferReceiptSchema.safeParse({ ...receipt, outcome: terminal,
    tables: outcome === 'committed' ? objects?.tables ?? [] : [], triggers: outcome === 'committed' ? objects?.triggers : undefined,
  });
  return parsed.success ? parsed.data : { ...receipt, outcome: terminal, tables: [], triggers: undefined };
}

/** PostgreSQL 原生和跨引擎结果共用计数口径，视图只记录已确认的结构。 */
function projectTransferredObject({ source, target, records: rows, created, view, counts, deleted: replacedRows }:
  Omit<PostgresTransferObjectResult, 'source'> & { source?: string }): DataTransferReceipt['tables'][number] {
  return { name: target, sourceName: source, kind: view ? 'view' : undefined, rows, structure: created ? 'created' : 'existing', replacedRows,
    ...(counts && { matchedRows: counts.matchedUpdates, insertedRows: counts.inserted, skippedSourceRows: counts.skippedExisting + counts.skippedMissing }) };
}

/** 返回体仍供原窗口使用。本地只接受独立白名单投影，结构保留与数据提交分别记载。 */
export function finishDataTransferReceipt(receipt: DataTransferReceipt,
  result: MysqlDataTransferResult | PostgresMysqlTransferResult | PostgresTableTransferOutcome): DataTransferReceipt {
  const unknown: DataTransferReceipt = { ...receipt, outcome: 'unknown' };
  if (!result || typeof result !== 'object') return unknown;
  let candidate: unknown;
  if ('outcome' in result) {
    if (receipt.kind === 'postgresql-single' || receipt.kind === 'postgresql-batch') {
      const outcomes = { rolledBack: 'rolled-back', notSent: 'not-committed', committed: 'completed', unknown: 'unknown' } as const;
      candidate = { ...receipt, outcome: outcomes[result.outcome],
        tables: result.outcome === 'committed' && Array.isArray(result.transferredObjects) ? result.transferredObjects.map(projectTransferredObject) : [] };
    }
  } else if (receipt.kind === 'mysql-family' && 'tables' in result && Array.isArray(result.tables) && result.status !== 'committed') {
    const { dataOutcome, tables, triggers, status: outcome } = result;
    candidate = { ...receipt, outcome, dataOutcome, tables: tables.map(({ name, sourceName, kind, content, structure, rows,
      replacedRows, matchedRows, insertedRows, skippedSourceRows, foreignKeys }) =>
      ({ name, sourceName, kind, content, structure, rows, replacedRows, matchedRows, insertedRows, skippedSourceRows, foreignKeys })),
      triggers: triggers?.map(({ name, table, status }) => ({ name, table, status })) };
  } else if (receipt.kind === 'cross-engine' && result.status === 'committed' && Array.isArray(result.tables)) {
    candidate = { ...receipt, outcome: 'completed', tables: result.tables.map(projectTransferredObject) };
  } else if (receipt.kind === 'cross-engine' && !('tables' in result)) {
    const outcomes = { rolledBack: 'rolled-back', notPublished: 'not-published', publishedUnverified: 'published-unverified', unknown: 'unknown' } as const;
    candidate = { ...receipt, outcome: outcomes[result.status] };
  }
  const parsed = dataTransferReceiptSchema.safeParse(candidate);
  return parsed.success ? parsed.data : unknown;
}

/** 恢复已确认的终态。只留有在途记录时，重启后提示核对目标。 */
export function recoverDataTransferTask(task: TaskRecord): TaskRecord {
  const { dataTransferReceipt: raw, errors: _errors, ...safe } = task;
  const parsed = dataTransferReceiptSchema.safeParse(raw);
  if (!parsed.success || dataTransferReceiptTaskKind(parsed.data) !== task.kind)
    return { ...safe, status: safe.status === 'cancelled' ? 'cancelled' : 'failed', progress: 0,
      message: dataTransferReceiptZh.unknown, finishedAt: safe.finishedAt ?? new Date().toISOString() };
  const receipt = parsed.data.outcome === 'pending' ? { ...parsed.data, outcome: 'unknown' as const } : parsed.data;
  return { ...safe, dataTransferReceipt: receipt, status: dataTransferTaskStatus(receipt, safe.status),
    progress: receipt.outcome === 'completed' ? 100 : 0, message: dataTransferReceiptZh[receipt.outcome],
    finishedAt: safe.finishedAt ?? new Date().toISOString() };
}
