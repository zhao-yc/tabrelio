import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { mysqlDataTransferEndpointSchema, mysqlDataTransferLimits, mysqlDataTransferTableModes, type MysqlDataTransferResult } from './mysqlDataTransfer';
import type { PostgresMysqlTransferResult } from './postgresMysqlTransfer';
import type { PostgresTableTransferOutcome, PostgresTransferObjectResult } from './postgresTableTransfer';
import { postgresTableTargetSchema } from './postgresTable';

const name = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const count = z.number().int().nonnegative();
const endpoint = z.object({ connection: name, database: name, dialect: z.enum(['mysql', 'mariadb', 'postgresql', 'sqlite']) }).strict();
const mysqlTransferDataOutcomeSchema = z.enum(['not-requested', 'not-sent', 'rolled-back', 'committed', 'unknown']);
const structure = z.enum(['pending', 'submitted', 'created', 'existing', 'updated', 'unverified']);
const verification = z.enum(['pending', 'submitted', 'verified', 'unverified']);
const tableReceipt = z.object({ name, sourceName: name.optional(), kind: z.literal('view').optional(),
  content: z.enum(mysqlDataTransferTableModes).optional(), structure, rows: count.nullable(),
  replacedRows: count.optional(), matchedRows: count.optional(), insertedRows: count.optional(), skippedSourceRows: count.optional(),
  foreignKeys: verification.optional(),
}).strict();
const triggerReceipt = z.object({ name, table: name, status: verification }).strict();
const objects = {
  tables: z.array(tableReceipt).max(mysqlDataTransferLimits.tables),
  triggers: z.array(triggerReceipt).max(1024).optional(),
};
const writeCounters = ['replacedRows', 'matchedRows', 'insertedRows', 'skippedSourceRows'] as const;
const transferCounters = ['rows', ...writeCounters] as const;

const isPostgresMysql = ({ kind, source, target }: { kind: string; source: z.infer<typeof endpoint>; target: z.infer<typeof endpoint> }) =>
  kind === 'cross-engine' && source.dialect === 'postgresql' && (target.dialect === 'mysql' || target.dialect === 'mariadb');

/** 只保存已登记的两端显示名称、引擎确认的对象状态与计数，排除 SQL、映射和驱动错误。 */
export const dataTransferReceiptSchema = z.object({
  kind: z.enum(['mysql-family', 'cross-engine', 'postgresql-single', 'postgresql-batch', 'sqlite', 'sqlite-mysql-create']), source: endpoint, target: endpoint,
  outcome: z.enum(['pending', 'completed', 'incomplete', 'unknown', 'rolled-back', 'not-published', 'published-unverified', 'not-sent', 'not-committed']),
  dataOutcome: mysqlTransferDataOutcomeSchema.optional(),
  ...objects,
}).strict().refine(receipt => {
  const sourcePostgres = receipt.source.dialect === 'postgresql', targetPostgres = receipt.target.dialect === 'postgresql';
  const sourceSqlite = receipt.source.dialect === 'sqlite', targetSqlite = receipt.target.dialect === 'sqlite';
  const mysqlFamily = receipt.kind === 'mysql-family';
  const staged = mysqlFamily || isPostgresMysql(receipt);
  const sqlite = receipt.kind === 'sqlite';
  const postgres = receipt.kind === 'postgresql-single' || receipt.kind === 'postgresql-batch';
  const sqliteToNetwork = receipt.kind === 'cross-engine' && sourceSqlite && receipt.source.database === 'main' && !targetSqlite;
  const networkToSqlite = receipt.kind === 'cross-engine' && !sourceSqlite && targetSqlite && receipt.target.database === 'main';
  const dialectsMatch = receipt.kind === 'sqlite-mysql-create' ? sourceSqlite && !targetSqlite && !targetPostgres && receipt.source.database === 'main'
    : sqlite ? sourceSqlite && targetSqlite && receipt.source.database === 'main' && receipt.target.database === 'main'
    : sqliteToNetwork || networkToSqlite || !sourceSqlite && !targetSqlite && (postgres ? sourcePostgres && targetPostgres : mysqlFamily ? !sourcePostgres && !targetPostgres : sourcePostgres !== targetPostgres);
  return dialectsMatch && (staged || !receipt.dataOutcome) && (mysqlFamily || sqlite || !receipt.triggers) &&
    (receipt.outcome !== 'pending' || (staged && receipt.dataOutcome !== undefined && receipt.tables.length > 0 ||
      !receipt.tables.length && !receipt.triggers && !receipt.dataOutcome)) &&
    (sqlite || receipt.outcome !== 'completed' || receipt.tables.length > 0) &&
    (receipt.outcome !== 'not-committed' || postgres) &&
    (!postgres && !sqlite || receipt.outcome === 'completed' || !receipt.tables.length) &&
    (receipt.kind !== 'postgresql-single' || receipt.tables.length <= 1 && !receipt.tables[0]?.kind) &&
    new Set(receipt.tables.map(item => item.name)).size === receipt.tables.length &&
    (sqlite || receipt.tables.every(({ rows, replacedRows, matchedRows, insertedRows, skippedSourceRows }) =>
      Math.max(rows ?? 0, replacedRows ?? 0, matchedRows ?? 0, insertedRows ?? 0, skippedSourceRows ?? 0) <= mysqlDataTransferLimits.rows)) &&
    (!receipt.triggers || receipt.triggers.every(item => receipt.tables.some(table => table.name === item.table && !table.kind))) &&
    (!staged || !receipt.dataOutcome || receipt.dataOutcome === 'committed' ||
      receipt.tables.every(table => table.rows === null && writeCounters.every(key => table[key] === undefined)));
}, '数据传输回执的对象或提交状态无效');

export type DataTransferReceipt = z.infer<typeof dataTransferReceiptSchema>;
export type DataTransferObjects = Pick<DataTransferReceipt, 'tables' | 'triggers'>;
export type MysqlTransferDataOutcome = z.infer<typeof mysqlTransferDataOutcomeSchema>;
/** 阶段事件只经过引擎和主进程，来源、目标及预览身份须与原请求一致。 */
export const mysqlDataTransferCheckpointSchema = z.object({
  previewId: z.uuid(), source: z.union([mysqlDataTransferEndpointSchema, postgresTableTargetSchema.omit({ table: true, tabId: true })]), target: mysqlDataTransferEndpointSchema,
  facts: z.object({ ...objects, dataOutcome: mysqlTransferDataOutcomeSchema }).strict(),
}).strict();
export type MysqlDataTransferCheckpoint = z.infer<typeof mysqlDataTransferCheckpointSchema>;
const transferCommands = {
  'mysql-family': 'mysql.dataTransfer.apply', 'cross-engine': 'mysql.dataTransfer.crossApply',
  'postgresql-single': 'postgres.tableTransfer.apply', 'postgresql-batch': 'postgres.tableTransfer.batch.apply',
  sqlite: 'sqlite.tableCreate.apply',
  'sqlite-mysql-create': 'mysql.createTable.sqlite.apply',
} as const satisfies Record<DataTransferReceipt['kind'], string>;
const sqliteMysqlApply = 'mysql.dataTransfer.sqliteApply';
const sqlitePostgresApply = 'postgres.createTable.sqlite.apply';
export type DataTransferApplyCommand = typeof transferCommands[keyof typeof transferCommands] | typeof sqliteMysqlApply | typeof sqlitePostgresApply;
export function isDataTransferApplyCommand(command: string): command is DataTransferApplyCommand {
  return command === sqliteMysqlApply || command === sqlitePostgresApply || Object.values(transferCommands).some(value => value === command);
}

export const dataTransferReceiptZh = {
  title: '数据传输', detail: '查看传输回执', table: '目标对象', structure: '结构状态', rows: '已提交行数',
  matched: '匹配写入', inserted: '插入', replaced: '替换删除', skipped: '跳过', keys: '外键', triggers: '触发器',
  none: '—', view: '视图', source: '来源', target: '目标',
  review: '重新核对传输表', reviewSource: '选择当前来源连接', reviewTarget: '选择当前目标连接',
  reviewIntro: '选择当前连接。将按回执中的库名和表对重新读取整表。历史回执只保存表对和计数，请按当前字段设置匹配键。',
  networkReviewIntro: '请绑定本次核对使用的连接。打开后可为回执中的两张表设置匹配键和筛选，或载入同一表对的比较方案。',
  chooseConnection: '请选择连接', noConnections: '请先添加或修复与回执引擎相同的连接。',
  invalidReview: '无法使用当前连接比较这些表对，请核对连接、重复映射或表与自身的配对。',
  openReview: '打开只读比较', returnToTasks: '返回任务中心',
  pending: '正在执行数据传输', completed: '数据传输已完成', incomplete: '数据传输未完成，请核对逐项结果',
  unknown: '数据传输结果待核对，请检查目标库', 'rolled-back': '目标事务已回滚', 'not-published': '新表尚未发布',
  'published-unverified': '目标表已发布，回读待核对', 'not-sent': '数据传输尚未发送', 'not-committed': '目标事务未提交',
  data: { 'not-requested': '仅传输结构', 'not-sent': '数据写入尚未发送', 'rolled-back': '数据事务已确认回滚',
    committed: '数据事务已确认提交', unknown: '数据事务结果待核对' },
  structures: { pending: '待处理', submitted: '已发送，待核对', created: '已确认创建', existing: '已有对象', updated: '已确认更新', unverified: '结果待核对' },
  verification: { pending: '待处理', submitted: '已发送，待核对', verified: '已验证', unverified: '结果待核对' },
} as const;

export function dataTransferReceiptTaskKind(receipt: DataTransferReceipt): DataTransferApplyCommand {
  if (receipt.kind === 'cross-engine' && receipt.target.dialect === 'sqlite') return transferCommands.sqlite;
  if (receipt.kind === 'cross-engine' && receipt.source.dialect === 'sqlite')
    return receipt.target.dialect === 'postgresql' ? sqlitePostgresApply : sqliteMysqlApply;
  return transferCommands[receipt.kind];
}

export function dataTransferTaskStatus(receipt: DataTransferReceipt, status: TaskRecord['status']): TaskRecord['status'] {
  if (receipt.outcome === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return receipt.outcome === 'pending' ? 'running' : 'failed';
}

function stageContinues(previous: string | undefined, next: string | undefined): boolean {
  return previous === next || !!next && next !== 'existing' && (previous === 'pending' || previous === 'submitted' && next !== 'pending');
}

/** 保留已确认的结构、事务和计数。后到的快照须与最初记录的对象清单和配对一致。 */
export function advanceMysqlTransferReceipt(receipt: DataTransferReceipt, facts: MysqlDataTransferCheckpoint['facts']): DataTransferReceipt | undefined {
  if (receipt.kind !== 'mysql-family' && !isPostgresMysql(receipt) || receipt.outcome !== 'pending' || !facts.tables.length ||
      facts.tables.some(table => table.structure === 'unverified' || table.foreignKeys === 'unverified') ||
      facts.triggers?.some(trigger => trigger.status === 'unverified')) return;
  if (receipt.tables.length) {
    if (receipt.tables.length !== facts.tables.length || receipt.triggers?.length !== facts.triggers?.length) return;
    const before = receipt.dataOutcome;
    if (before !== facts.dataOutcome && !(before === 'not-sent' && facts.dataOutcome !== 'not-requested') &&
        !(before === 'unknown' && (facts.dataOutcome === 'committed' || facts.dataOutcome === 'rolled-back'))) return;
    const sameTables = receipt.tables.every((item, index) => {
      const next = facts.tables[index];
      return item.name === next.name && item.sourceName === next.sourceName && item.kind === next.kind && item.content === next.content &&
        stageContinues(item.structure, next.structure) && stageContinues(item.foreignKeys, next.foreignKeys) &&
        (before !== 'committed' || transferCounters.every(key => item[key] === next[key]));
    });
    const sameTriggers = receipt.triggers?.every((item, index) => {
      const next = facts.triggers?.[index];
      if (!next) return false;
      return item.name === next.name && item.table === next.table && stageContinues(item.status, next.status);
    }) ?? true;
    if (!sameTables || !sameTriggers) return;
  }
  const result = dataTransferReceiptSchema.safeParse({ ...receipt, ...facts });
  return result.success ? result.data : undefined;
}

/** 收不到原请求终态时，至多确认已落盘的事实。阶段之间的任何未确认状态都必须复查。 */
export function interruptedDataTransferReceipt(receipt: DataTransferReceipt): DataTransferReceipt {
  if (receipt.outcome !== 'pending') return receipt;
  if (receipt.kind !== 'mysql-family' && !isPostgresMysql(receipt) || !receipt.tables.length) return { ...receipt, outcome: 'unknown' };
  return { ...receipt, outcome: 'unknown', dataOutcome: receipt.dataOutcome === 'not-sent' ? 'unknown' : receipt.dataOutcome,
    tables: receipt.tables.map(table => ({ ...table,
      structure: table.structure === 'pending' ? 'unverified' : table.structure,
      foreignKeys: table.foreignKeys === 'pending' ? 'unverified' : table.foreignKeys })),
    triggers: receipt.triggers?.map(trigger => ({ ...trigger, status: trigger.status === 'pending' ? 'unverified' : trigger.status })),
  };
}

/** SQLite 传输的事务终态取自目标执行回执。逐表计数无法校验时仍保留真实提交确认。 */
export function settleSqliteTransferReceipt(receipt: DataTransferReceipt,
  outcome: 'committed' | 'rolled-back' | 'not-sent' | 'unknown' | 'not-published' | 'published-unverified',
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
  const unknown = interruptedDataTransferReceipt(receipt);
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
    const facts = { dataOutcome, tables: tables.map(({ name, sourceName, kind, content, structure, rows,
      replacedRows, matchedRows, insertedRows, skippedSourceRows, foreignKeys }) =>
      ({ name, sourceName, kind, content, structure, rows, replacedRows, matchedRows, insertedRows, skippedSourceRows, foreignKeys })),
      triggers: triggers?.map(({ name, table, status }) => ({ name, table, status })) };
    if (receipt.tables.length && (!dataOutcome || !advanceMysqlTransferReceipt(receipt, { ...facts, dataOutcome }))) return unknown;
    candidate = { ...receipt, outcome, ...facts };
  } else if (receipt.kind === 'cross-engine' && result.status === 'committed' && Array.isArray(result.tables)) {
    const tables = result.tables.map(({ dataIncluded, ...item }) => ({
      ...projectTransferredObject({ ...item, records: dataIncluded === false ? null : item.records }),
      ...(typeof dataIncluded === 'boolean' ? { content: dataIncluded ? 'all' as const : 'schema' as const } : {}),
    }));
    if (receipt.dataOutcome) {
      const counts = new Map(tables.map(table => [table.name, table]));
      if (counts.size !== tables.length || receipt.tables.length !== tables.length || receipt.tables.some(table => !counts.has(table.name))) return unknown;
      if (receipt.tables.some(table => {
        const actual = counts.get(table.name)!;
        return actual.sourceName !== undefined && actual.sourceName !== table.sourceName ||
          actual.content !== undefined && actual.content !== table.content;
      })) return unknown;
      const facts = { dataOutcome: 'committed' as const, tables: receipt.tables.map(table => ({ ...table, ...counts.get(table.name), sourceName: table.sourceName })) };
      const settled = advanceMysqlTransferReceipt(receipt, facts);
      if (settled) candidate = { ...settled, outcome: 'completed' };
    } else candidate = { ...receipt, outcome: 'completed', tables };
  } else if (result.status === 'incomplete' && 'created' in result) {
    if (!isPostgresMysql(receipt) || !Array.isArray(result.created)) return unknown;
    const created = new Set(result.created);
    if (!created.size || created.size !== result.created.length || receipt.tables.length &&
        (receipt.tables.filter(table => table.structure !== 'existing').length !== created.size ||
          receipt.tables.some(table => created.has(table.name) !== (table.structure !== 'existing')))) return unknown;
    const facts = { dataOutcome: result.dataOutcome, tables: receipt.tables.length ? receipt.tables.map(table => ({ ...table,
      structure: created.has(table.name) ? 'created' as const : 'existing' as const, rows: null })) :
      result.created.map(name => ({ name, structure: 'created' as const, rows: null })) };
    const settled = advanceMysqlTransferReceipt(receipt, facts);
    if (settled) candidate = { ...settled, outcome: 'incomplete' };
  } else if (receipt.kind === 'cross-engine' && !('tables' in result)) {
    const outcomes = { rolledBack: 'rolled-back', notSent: 'not-sent', notPublished: 'not-published',
      publishedUnverified: 'published-unverified', unknown: 'unknown' } as const;
    candidate = { ...(receipt.dataOutcome ? unknown : receipt), outcome: outcomes[result.status] };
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
  const receipt = interruptedDataTransferReceipt(parsed.data);
  return { ...safe, dataTransferReceipt: receipt, status: dataTransferTaskStatus(receipt, safe.status),
    progress: receipt.outcome === 'completed' ? 100 : 0, message: dataTransferReceiptZh[receipt.outcome],
    finishedAt: safe.finishedAt ?? new Date().toISOString() };
}
