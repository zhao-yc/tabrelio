import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import type { FileImportConflictCounts } from '../shared/fileImportConflict';
import type { TransferRows, TransferTable, TransferValues } from './mysqlDataTransfer';
import type { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import { addTransferRowDigest } from './transferRowDigest';

export interface CrossSyncProof {
  stamp: string;
  mysqlId?: string;
  mysqlSourceStamp?: string;
  target: TransferRows;
}

export interface CrossSyncTable extends CrossSyncProof {
  keys: string[];
  changedFields: string[];
  inserted: number;
  rows: TransferValues[];
}

export interface CrossSyncSelection { targetKey: string; tables: CrossSyncTable[]; }

export function mysqlCompareTableStamp(table: TransferTable) {
  return JSON.stringify([table.serverIdentity, table.version, table.definitionKey, table.checks, table.foreignKeys,
    table.mode.split(',').filter(value => value !== 'NO_AUTO_VALUE_ON_ZERO')]);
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

export async function assertCrossSyncTarget(table: CrossSyncTable, stamp: string, keyHex: string,
  read: (budget: { rows: number; bytes: number }, key: Buffer) => Promise<TransferRows>, mysqlId?: string) {
  const message = '目标表或核对范围内的原值已变化，请重新核对';
  if (table.stamp !== stamp || table.mysqlId !== mysqlId) throw Error(message);
  const key = Buffer.from(keyHex, 'hex');
  try {
    const current = await read({ rows: limits.rows, bytes: limits.bytes }, key);
    if (current.records !== table.target.records || current.bytes !== table.target.bytes || current.digest !== table.target.digest)
      throw Error(message);
  } finally { key.fill(0); }
}

/** 有些排序规则认为不同的字节键相等。按目标原生规则得到的实际新增和更新数须与选择一致。 */
export function assertCrossSyncCounts(selection: CrossSyncTable, counts: FileImportConflictCounts) {
  if (counts.inserted !== selection.inserted || counts.matchedUpdates !== selection.rows.length - selection.inserted ||
      counts.skippedExisting || counts.skippedMissing) throw Error('所选差异与目标实际匹配结果不一致，请核对目标唯一键和排序规则');
}
