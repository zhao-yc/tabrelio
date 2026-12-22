import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import type { DataRow } from '../shared/contracts';
import { convertSqliteImportValue, sqliteTableImportLimits, type SqliteTableImportSourceKind } from '../shared/sqliteTableImport';
import { postgresSqliteTransferLimits as limits } from '../shared/postgresSqliteTransfer';
import { sqliteDataCompareLimits } from '../shared/sqliteDataCompare';
import type { SqliteNetworkIndex, SqliteNetworkStructureColumn } from '../shared/sqliteNetworkStructure';
import type { SqliteValue } from './sqlite/protocol';

export interface SqliteTransferDestination { path: string; device: string; inode: string; }
export type SqliteTransferReadMode = 'structure' | 'indexes' | 'data';
export const emptySqliteTransferRows = { records: 0, sample: [], sampleOmitted: false,
  source: { bytes: 2, sha256: createHash('sha256').update('[]').digest('hex') } };
export interface SqliteTransferSnapshot {
  sourceColumns: string[]; kinds: SqliteTableImportSourceKind[]; schema: string; source: { bytes: number; sha256: string };
  records: number; sample: DataRow[]; sampleOmitted: boolean; rowDigest?: string; comparisonValues?: SqliteValue[][];
  comparisonKeyScopeVerified?: true;
  structure?: SqliteNetworkStructureColumn[];
  indexes?: SqliteNetworkIndex[];
  primaryIndexNames?: string[];
  indexEditStamp?: string;
}

/** 跨引擎核对使用迁移本就采用的 SQLite 类型投影，仅在引擎内保留选定列的有界原值。 */
export function sqliteComparisonValues(row: DataRow, columns: readonly string[], kinds: readonly SqliteTableImportSourceKind[]) {
  return columns.map((column, index) => {
    const value = convertSqliteImportValue(row[column], kinds[index]);
    if (value === undefined) throw Error(`网络库字段「${column}」的值无法精确表示为 SQLite 类型`);
    return value;
  });
}

export function collectSqliteComparisonValues(columns: readonly string[], kinds: readonly SqliteTableImportSourceKind[]) {
  const values: SqliteValue[][] = [];
  let bytes = 0;
  function appendValues(converted: SqliteValue[]) {
    if (values.length >= sqliteDataCompareLimits.rows) throw Error('数据核对每侧最多读取 10,000 行');
    bytes += Buffer.byteLength(JSON.stringify(converted)) + 1;
    if (bytes > sqliteDataCompareLimits.bytes) throw Error('数据核对每侧最多读取 8 MiB');
    values.push(converted);
  }
  return { values, appendValues, append: (row: DataRow) => appendValues(sqliteComparisonValues(row, columns, kinds)) };
}

export function sqliteTransferProjection<T extends { name: string }>(columns: T[], projection?: string[]): T[] {
  if (!projection) return columns;
  const catalogue = new Map(columns.map(column => [column.name, column]));
  return projection.map(name => {
    const column = catalogue.get(name);
    if (!column) throw Error(`网络库字段「${name}」已不存在，请重新设置字段配对`);
    return column;
  });
}

/** 只在核对 Main 授权的空文件身份后写入。预检查可仅计算样本和摘要，文件逐块落入私有目录。 */
export async function openSqliteTransferSnapshot(check: () => void, destination?: SqliteTransferDestination,
  comparison?: ReturnType<typeof collectSqliteComparisonValues>) {
  let file: FileHandle | undefined;
  const hash = createHash('sha256'), sample: DataRow[] = [];
  let records = 0, bytes = 0, sampleBytes = 0, sampleTruncated = false;
  const chunks: string[] = [];
  let queuedBytes = 0;
  async function push(chunk: Buffer) {
    check();
    bytes += chunk.length;
    if (bytes > limits.bytes) throw Error('数据库来源超过 256 MiB 编码预算');
    hash.update(chunk);
    if (file) for (let offset = 0; offset < chunk.length;) {
      check();
      const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset);
      if (!bytesWritten) throw Error('数据库来源暂存写入不完整');
      offset += bytesWritten;
    }
  }
  async function flush() {
    if (!chunks.length) return;
    await push(Buffer.from(chunks.join('')));
    chunks.length = 0;
    queuedBytes = 0;
  }
  const close = async () => { await file?.close(); file = undefined; };
  try {
    if (destination) {
      file = await open(destination.path, constants.O_WRONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW ?? 0));
      const object = await file.stat({ bigint: true });
      if (!object.isFile() || object.size !== 0n || String(object.dev) !== destination.device || String(object.ino) !== destination.inode)
        throw Error('SQLite 传输暂存文件身份已变化');
    }
    await push(Buffer.from('['));
  } catch (reason) {
    await close();
    throw reason;
  }
  return {
    async append(row: DataRow) {
      check();
      comparison?.append(row);
      const json = JSON.stringify(row), size = Buffer.byteLength(json);
      if (sample.length < sqliteTableImportLimits.sampleRows && sampleBytes + size < sqliteTableImportLimits.sampleBytes / 2) {
        sampleTruncated ||= Object.values(row).some(value => typeof value === 'string' && value.length > 120);
        sample.push(Object.fromEntries(Object.entries(row).map(([key, value]) =>
          [key, typeof value === 'string' ? value.slice(0, 120).replace(/[\uD800-\uDBFF]$/, '') : null])));
        sampleBytes += size + 1;
      }
      chunks.push((records++ ? ',' : '') + json);
      queuedBytes += size + 1;
      if (queuedBytes >= 128 * 1024) await flush();
    },
    async finish() {
      await flush();
      await push(Buffer.from(']'));
      await close();
      return { records, sample, sampleOmitted: sampleTruncated || records > sample.length, source: { bytes, sha256: hash.digest('hex') },
        ...(comparison ? { comparisonValues: comparison.values } : {}) };
    },
    close,
  };
}
