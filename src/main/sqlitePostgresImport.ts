import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, realpath, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqlitePostgresCell, sqlitePostgresSnapshotColumn } from '../engine/postgres/sqliteImportSnapshot';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import type { SqlitePostgresSource } from '../shared/postgresTable';
import { buildSqliteTableSelect, readSqliteTableCatalogue, sqliteExactTextProjection, withSqliteReadSnapshot,
  type SqliteTableBrowseControl } from './sqliteTableBrowse';

export interface SqlitePostgresPreview {
  schemaKey: string; header: string[]; records: number; bytes: number; sha256: string; sample: (string | null)[][];
}
export type SqlitePostgresSnapshotWrite = (chunk: Buffer) => Promise<void>;
const limits = { bytes: 256 * 1024 * 1024, rowBytes: 4 * 1024 * 1024, rows: 100_000 };

/** 预览只留摘要。提交时在另一次只读快照中重建相同字节，变动的表或行不能沿用原确认。 */
export function readSqlitePostgresSource(driver: SqliteDriverSession, source: SqlitePostgresSource, taskId: string,
  control: SqliteTableBrowseControl, write?: SqlitePostgresSnapshotWrite): Promise<SqlitePostgresPreview> {
  return withSqliteReadSnapshot(driver, control, async () => {
    const { check } = control;
    const kinds: unknown[] = [];
    const kindResult = await driver.execute("SELECT type FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY", {
      parameters: [source.table], maxRows: 2, onBatch: batch => { check(); kinds.push(...batch.rows.map(row => row[0])); },
    });
    if (kindResult.statements[0]?.truncated || kinds.length !== 1 || kinds[0] !== 'table' || /^sqlite_/i.test(source.table))
      throw Error('只有 SQLite 普通用户表可传输到 PostgreSQL');
    const catalogue = await readSqliteTableCatalogue(driver, source.table, control);
    const header = catalogue.columns.map(column => column.name);
    const plan = buildSqliteTableSelect({ ...source, database: 'main', taskId, offset: 0, limit: 1, sort: [] },
      catalogue.columns, header, true, sqliteExactTextProjection);
    const hash = createHash('sha256'), sample: (string | null)[][] = [];
    let bytes = 0, records = 0;
    async function push(buffer: Buffer) {
      check();
      bytes += buffer.length;
      if (bytes > limits.bytes) throw Error('SQLite 来源超过 256 MiB 传输预算，请筛选后分批传输');
      hash.update(buffer);
      await write?.(buffer);
    }
    await push(Buffer.from('['));
    const result = await driver.streamRead(plan.sql, {
      parameters: plan.parameters, batchRows: 64,
      onStatement(statement) {
        check();
        if (statement.index !== 0 || statement.columns.length !== header.length ||
            statement.columns.some((column, index) => column.name !== header[index]))
          throw Error('SQLite 来源字段与实际快照不一致');
      },
      async onBatch(batch) {
        check();
        if (batch.index !== 0) throw Error('SQLite 来源出现额外结果集');
        const chunks: Buffer[] = [];
        let batchBytes = 0;
        for (const row of batch.rows) {
          check();
          if (row.length !== header.length || records >= limits.rows)
            throw Error('SQLite 来源行宽不一致或超过 100,000 行，请筛选后分批传输');
          const cells = row.map(sqlitePostgresCell);
          const encoded = Object.fromEntries(cells.map((value, index) => [sqlitePostgresSnapshotColumn(index), value]));
          const chunk = Buffer.from((records ? ',' : '') + JSON.stringify(encoded));
          if (chunk.length > limits.rowBytes) throw Error('SQLite 来源有单行超过 4 MiB');
          chunks.push(chunk);
          batchBytes += chunk.length;
          if (batchBytes >= limits.rowBytes) {
            await push(Buffer.concat(chunks, batchBytes));
            chunks.length = 0;
            batchBytes = 0;
          }
          if (records < 5) sample.push(cells.slice(0, 12).map(value => value === null ? null :
            (value[0] === 'b' ? 'BLOB ' : '') + value.slice(1, 121).replace(/[\uD800-\uDBFF]$/, '') + (value.length > 121 ? '…' : '')));
          records++;
        }
        if (batchBytes) await push(Buffer.concat(chunks, batchBytes));
      },
    });
    if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== records)
      throw Error('SQLite 来源未取得完整读取回执');
    await push(Buffer.from(']'));
    if (!records) throw Error('SQLite 来源没有命中记录');
    return { schemaKey: catalogue.schemaKey, header, records, bytes, sha256: hash.digest('hex'), sample };
  });
}

/** 临时数据仅存在于确认后的在途任务；文件随事务回执释放，目录和文件只清理原身份。 */
export async function createSqlitePostgresSpool() {
  const created = await mkdtemp(join(tmpdir(), 'dbark-sqlite-postgres-'));
  let directory = created;
  try {
    directory = await realpath(created);
    const parent = await lstat(directory, { bigint: true });
    if (!parent.isDirectory()) throw Error('SQLite 临时快照目录无效');
    const path = join(directory, 'snapshot.json');
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    try {
      const original = await handle.stat({ bigint: true });
      let closed = false;
      const close = async () => { if (!closed) { await handle.close(); closed = true; } };
      const owned = (left: typeof original, right: typeof original) => left.dev === right.dev && left.ino === right.ino;
      return {
        path,
        device: String(original.dev),
        inode: String(original.ino),
        async write(buffer: Buffer) {
          let offset = 0;
          while (offset < buffer.length) {
            const { bytesWritten } = await handle.write(buffer, offset, buffer.length - offset);
            if (!bytesWritten) throw Error('SQLite 临时快照写入未完成');
            offset += bytesWritten;
          }
        },
        close,
        async dispose() {
          await close();
          const currentParent = await lstat(directory, { bigint: true }), current = await lstat(path, { bigint: true });
          if (!owned(parent, currentParent) || !currentParent.isDirectory() || !owned(original, current) || !current.isFile())
            throw Error('SQLite 临时快照路径身份已改变');
          await unlink(path);
          await rmdir(directory);
        },
      };
    } catch (reason) {
      await handle.close();
      throw reason;
    }
  } catch (reason) {
    await rmdir(directory).catch(() => undefined);
    throw reason;
  }
}
