import { createHash, randomBytes } from 'node:crypto';
import type { SqliteDatabaseSource } from '../shared/sqliteTableCreate';
import type { SqliteNetworkCompareProjection } from '../shared/sqliteNetworkCompare';
import type { SqliteTransferDestination, SqliteTransferReadMode, SqliteTransferSnapshot } from '../engine/sqliteTransferSnapshot';
import type { SqliteTransferFile } from './sqliteTableImport';
import { createSqlitePostgresSpool } from './sqlitePostgresImport';

export interface SqliteDatabaseBinding { endpoint: SqliteDatabaseSource; key: string; stamp?: string; mode?: SqliteTransferReadMode; }
export type SqliteDatabaseRead = (source: SqliteDatabaseSource, taskId: string, key: string, destination?: SqliteTransferDestination,
  mode?: SqliteTransferReadMode, comparison?: SqliteNetworkCompareProjection) => Promise<SqliteTransferSnapshot>;
export type SqliteDatabaseSpool = Awaited<ReturnType<typeof createSqlitePostgresSpool>>;

export function bindSqliteDatabase(endpoint: SqliteDatabaseSource, mode?: SqliteTransferReadMode): SqliteDatabaseBinding {
  return { endpoint, key: randomBytes(32).toString('hex'), mode };
}

/** 原文档只持有目录与行摘要。每次重新读取后为本次暂存签发实际文件身份和字节摘要。 */
export async function captureSqliteDatabase(binding: SqliteDatabaseBinding, operation: { check(): void; sent: boolean },
  read: SqliteDatabaseRead, taskId: string, materialize: boolean) {
  let spool: SqliteDatabaseSpool | undefined;
  const mysql = 'family' in binding.endpoint;
  try {
    if (materialize && binding.mode !== 'structure') { spool = await createSqlitePostgresSpool(); await spool.close(); }
    operation.check(); operation.sent = true;
    const destination = spool && { path: spool.path, device: spool.device, inode: spool.inode };
    const snapshot = await read(binding.endpoint, taskId, binding.key, destination, binding.mode);
    operation.check();
    const keyed = mysql && binding.mode !== 'structure';
    if (keyed && !snapshot.rowDigest) throw Error('未确认 MySQL／MariaDB 来源记录摘要');
    const stamp = createHash('sha256').update(JSON.stringify([snapshot.schema, snapshot.sourceColumns, snapshot.kinds,
      snapshot.records, snapshot.source.bytes, keyed ? snapshot.rowDigest : snapshot.source.sha256])).digest('hex');
    if (binding.stamp && binding.stamp !== stamp)
      throw Error((mysql ? 'MySQL／MariaDB' : 'PostgreSQL') + ' 来源结构或记录已变化，请重新检查；尚未写入 SQLite');
    binding.stamp = stamp;
    const snapshotFile: SqliteTransferFile | undefined = destination && { ...destination, source: snapshot.source };
    return { snapshot, spool, snapshotFile };
  } catch (reason) {
    await spool?.dispose().catch(() => undefined);
    throw reason;
  } finally {
    // 读取来源的投递状态不能充当 SQLite 写入的事实。
    operation.sent = false;
  }
}
