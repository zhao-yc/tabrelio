import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import type { FileImportConflictCounts } from '../shared/fileImportConflict';
import type { DataSyncSqlReviewStatement } from '../shared/dataSyncSqlReviewText';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import type { TransferRows, TransferTable, TransferValues } from './mysqlDataTransfer';
import type { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import { addTransferRowDigest, transferRowFingerprint } from './transferRowDigest';

export interface CrossSyncProof {
  stamp: string;
  mysqlId?: string;
  sourceStamp: string;
  target: TransferRows;
  targetFilter?: PostgresAdvancedTableFilter;
  comparison?: { fields: { source: string; target: string }[]; target: TransferRows; writable: number[] };
}

export interface CrossSyncTable extends CrossSyncProof {
  keys: string[];
  updates: CrossSyncUpdate[];
  inserted: number;
  rows: TransferValues[];
  before: TransferValues[];
  deletions: TransferValues[];
}

export interface CrossSyncUpdate {
  fields: number[];
  records: { source: TransferValues; targetKey: TransferValues; preserved?: { position: number; values: TransferValues } }[];
}

/** 写入列使用转换后的来源值，其余列逐项保留目标快照中的原值。 */
export function crossSyncExpectedUpdate(source: TransferValues, fields: readonly number[], before: TransferValues) {
  return before.map((value, index) => fields.includes(index) ? source[index] : value);
}

export function crossSyncUpdateIndexes(table: CrossSyncTable) {
  return new Set(table.updates.flatMap(update => update.fields));
}

export interface CrossSyncSelection { targetKey: string; tables: CrossSyncTable[]; }

export interface CrossSyncReviewTable {
  table: string;
  preparation?: DataSyncSqlReviewStatement[];
  deletes: DataSyncSqlReviewStatement[];
  writes: DataSyncSqlReviewStatement[];
}

/** 审阅按实际提交的两阶段顺序展示：子表优先删除，父表优先写入。 */
export function crossSyncReviewGroups(tables: readonly CrossSyncReviewTable[], order: readonly number[]) {
  const preparation = tables.flatMap(({ table, preparation }) => preparation?.length ?
    [{ table: '暂存 · ' + table, statements: preparation }] : []);
  const deletes = [...order].reverse().flatMap(index => {
    const { table, deletes } = tables[index];
    return deletes.length ? [{ table: '删除 · ' + table, statements: deletes }] : [];
  });
  const writes = order.flatMap(index => {
    const { table, writes } = tables[index];
    return writes.length ? [{ table: '写入 · ' + table, statements: writes }] : [];
  });
  return [...preparation, ...deletes, ...writes];
}

/** 只用能证明覆盖所有候选的键条件。遇到无法缩小范围的键时沿用原有读流。 */
export function crossSyncKeyCandidates(keys: readonly TransferValues[], condition: (value: string, index: number) => string | undefined) {
  const clauses: string[] = [];
  for (const tuple of keys) {
    const parts = tuple.flatMap((value, index) => {
      if (value === null || !/^(?:[0-9a-f]{2})*$/i.test(value)) throw Error('无法核对待删除记录的匹配键原值');
      const predicate = condition(value, index);
      return predicate ? [predicate] : [];
    });
    if (!parts.length) return undefined;
    clauses.push('(' + parts.join(' AND ') + ')');
  }
  return clauses.length ? '(' + clauses.join(' OR ') + ')' : undefined;
}

/** 只为可由两端无歧义解析的公历键生成原生筛选，其它格式仍在原读取路径中核对。 */
export function crossSyncCivilKey(value: string, dateOnly: boolean) {
  const shape = dateOnly ? /^[1-9]\d{3}-\d{2}-\d{2}$/ : /^[1-9]\d{3}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?$/;
  if (!shape.test(value)) return undefined;
  const date = value.slice(0, 10), parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? value : undefined;
}

/** 删除前再读一次未筛选的来源键。其它来源值变化仍沿用用户确认的核对快照。 */
export async function assertCrossSyncSourceAbsence(selection: CrossSyncTable, stamp: string, key: Buffer, indexes: number[],
  budget: { rows: number; bytes: number },
  read: (budget: { rows: number; bytes: number }, key: Buffer, accept: (values: TransferValues) => Promise<void>) => Promise<TransferRows>) {
  if (stamp !== selection.sourceStamp) throw Error('待删除记录的来源表定义已变化，请重新核对');
  const fingerprint = (values: TransferValues) => transferRowFingerprint(key, values.map(value => value?.toUpperCase() ?? null));
  const deleted = new Set(selection.deletions.map(row => fingerprint(indexes.map(index => row[index]))));
  const current = await read(budget, key, async values => {
    if (deleted.has(fingerprint(values))) throw Error('待删除记录的匹配键已出现在来源，请检查来源筛选或重新核对');
  });
  budget.rows -= current.records;
  budget.bytes -= current.bytes;
}

export const crossSyncDeleteCount = (sync?: CrossSyncSelection, index?: number) =>
  index === undefined ? sync?.tables.reduce((count, table) => count + table.deletions.length, 0) ?? 0 : sync?.tables[index].deletions.length ?? 0;

export function mysqlCompareTableStamp(table: TransferTable) {
  return JSON.stringify([table.serverIdentity, table.version, table.definitionKey, table.checks, table.foreignKeys,
    table.mode.split(',').filter(value => value !== 'NO_AUTO_VALUE_ON_ZERO')]);
}

/** 核对键的列集合须与一个完整普通唯一索引相同，预览和执行共用这份目录判定。 */
export function findMysqlCrossSyncKey(table: TransferTable, keys: readonly string[]) {
  return table.indexes.find(index => {
    if (index.method !== 'BTREE' || index.kind !== 'primary' && index.kind !== 'unique' || index.parts.length !== keys.length) return false;
    const columns = new Set(index.parts.flatMap(part => part.columnName && part.prefixLength === undefined ? [part.columnName] : []));
    return columns.size === keys.length && keys.every(name => columns.has(name));
  });
}

/** 仅接受比较时保留的原始值。写入服务仍执行选键、类型和最终回读校验。 */
export function stageCrossSyncRows(staging: MysqlDataTransferStaging, selection: CrossSyncTable, check: () => void) {
  return staging.stageRows(check, async accept => {
    let bytes = 0, sum = 0n;
    for (const row of selection.rows) {
      check();
      const width = row.reduce((total, value) => total + (value?.length ?? 0) + 8, 0);
      if (width > limits.rowBytes) throw Error('所选记录超过单行传输字节上限');
      bytes += width;
      sum = addTransferRowDigest(sum, staging.digestKey, row);
      await accept(row, width);
    }
    return { records: selection.rows.length, bytes, digest: sum.toString(16) };
  });
}

type CrossSyncTargetRead = (budget: { rows: number; bytes: number }, key: Buffer) => Promise<TransferRows>;

async function verifyTargetRows(keyHex: string, read: CrossSyncTargetRead, expected: (key: Buffer) => TransferRows, message: string) {
  const key = Buffer.from(keyHex, 'hex');
  try {
    const current = await read({ rows: limits.rows, bytes: limits.bytes }, key);
    const wanted = expected(key);
    if (current.records !== wanted.records || current.bytes !== wanted.bytes || current.digest !== wanted.digest)
      throw Error(message);
  } finally { key.fill(0); }
}

export async function assertCrossSyncTarget(table: CrossSyncTable, stamp: string, keyHex: string, read: CrossSyncTargetRead, mysqlId?: string) {
  const message = '目标表或核对范围内的原值已变化，请重新核对';
  if (table.stamp !== stamp || table.mysqlId !== mysqlId) throw Error(message);
  await verifyTargetRows(keyHex, read, () => table.comparison?.target ?? table.target, message);
}

/** 在同一目标事务中核对筛选后的最终集合。预计范围仅移除旧行、加入所选的完整映射值。 */
export async function verifyFilteredCrossSyncResult(table: CrossSyncTable, keyHex: string, read: CrossSyncTargetRead,
  postgresSourceProof?: (row: TransferValues) => TransferValues) {
  const inserted = postgresSourceProof ? table.rows.map(postgresSourceProof) : [...table.rows];
  const targetProof = (row: TransferValues) => postgresSourceProof ? row.map(value => value?.toLowerCase() ?? null) : row;
  for (const { fields, records } of table.updates) for (const { preserved } of records) if (preserved)
    inserted[preserved.position] = crossSyncExpectedUpdate(inserted[preserved.position], fields, targetProof(preserved.values));
  const before = [...table.before, ...table.deletions];
  const removed = before.map(targetProof);
  const bytes = (rows: TransferValues[]) => rows.reduce((total, row) =>
    total + row.reduce((length, value) => length + (value?.length ?? 0) + 8, 0), 0);
  await verifyTargetRows(keyHex, read, key => {
    const added = inserted.reduce((sum, row) => addTransferRowDigest(sum, key, row), BigInt('0x' + table.target.digest));
    const subtracted = removed.reduce((sum, row) => addTransferRowDigest(sum, key, row), 0n);
    return { records: table.target.records + inserted.length - removed.length, bytes: table.target.bytes + bytes(inserted) - bytes(removed),
      digest: BigInt.asUintN(256, added - subtracted).toString(16) };
  }, '所选记录的写入结果与目标筛选范围不一致');
}

/** 有些排序规则认为不同的字节键相等。按目标原生规则得到的实际新增和更新数须与选择一致。 */
export function assertCrossSyncCounts(selection: CrossSyncTable, counts: FileImportConflictCounts) {
  if (counts.inserted !== selection.inserted || counts.matchedUpdates !== selection.rows.length - selection.inserted ||
      counts.skippedExisting || counts.skippedMissing) throw Error(selection.targetFilter ?
    '所选差异与完整目标的匹配结果不一致，请检查筛选范围外的匹配键或排序规则' :
    '所选差异与目标实际匹配结果不一致，请核对目标唯一键和排序规则');
}
