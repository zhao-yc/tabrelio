import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { sqliteTableImportLimits } from '../../shared/sqliteTableImport';

const sqliteJsonConversionBytes = 4 * 1024 * 1024;

/** 只在首次遇到映射到 JSON 的 BLOB 时打开内存连接，由读取本批快照的调用方负责释放。 */
export class SqliteJsonTransferReader {
  private db?: DatabaseSync;
  private statement?: StatementSync;
  private readonly utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

  read(base64: string, interpretation: 'transfer' | 'native' = 'transfer'): string {
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length > sqliteJsonConversionBytes || bytes.toString('base64') !== base64) throw Error('BLOB 字节无效或超出 JSONB 转换上限');
    const explicit = interpretation === 'native';
    const result = this.converter().get(bytes, explicit ? 1 : 0);
    if (result?.native !== 1) throw Error('BLOB 不是有效的 SQLite JSONB');
    if (!explicit && result.legacy === 1) throw Error('BLOB 可解释为 SQLite JSONB 和文本 JSON，无法确认来源格式');
    if (!(result.document instanceof Uint8Array)) throw Error('SQLite 未返回已核验的 JSONB 文本');
    try { return this.utf8.decode(result.document); }
    catch { throw Error('SQLite JSONB 转换结果包含无效的 UTF-8'); }
  }

  private converter(): StatementSync {
    if (this.statement) return this.statement;
    const db = new DatabaseSync(':memory:', { allowExtension: false, defensive: true });
    this.db = db;
    db.limits.length = Math.min(db.limits.length, sqliteJsonConversionBytes);
    // 严格核对 BLOB 格式。只有用户显式选择的查看方式才允许按原生格式解释歧义字节。
    this.statement = db.prepare(`WITH source(value, explicit) AS (VALUES (?, ?)), validity AS MATERIALIZED (
      SELECT value, explicit, json_valid(value, 8) AS native, json_valid(CAST(value AS TEXT), 2) AS legacy FROM source
    ) SELECT native, legacy,
      CASE WHEN native = 1 AND (explicit = 1 OR legacy = 0) THEN CAST(json(value) AS BLOB) END AS document FROM validity`);
    return this.statement;
  }

  close(): void {
    const db = this.db;
    this.db = undefined;
    this.statement = undefined;
    db?.close();
  }
}

/** 在独立内存库中编码传输文档。绑定前完成校验，预检与提交回读可比较同一份原生字节。 */
export class SqliteJsonTransferWriter {
  private db?: DatabaseSync;
  private statement?: StatementSync;

  encode(value: string): string | undefined {
    if (value.includes('\0') || Buffer.byteLength(value) > sqliteTableImportLimits.sourceValueBytes) return undefined;
    if (!this.statement) {
      this.db = new DatabaseSync(':memory:', { allowExtension: false, defensive: true });
      this.db.limits.length = Math.min(this.db.limits.length, sqliteJsonConversionBytes);
      // 只接受标准 JSON。让 SQLite 编码原文，避免 JavaScript 数字舍入和重复成员被合并。
      this.statement = this.db.prepare('SELECT CASE WHEN json_valid(value, 1) THEN jsonb(value) END AS document FROM (SELECT ? AS value)');
    }
    const document = this.statement.get(value)?.document;
    return document instanceof Uint8Array && document.length <= sqliteTableImportLimits.valueBytes
      ? Buffer.from(document).toString('base64') : undefined;
  }

  close(): void {
    this.statement = undefined;
    this.db?.close();
    this.db = undefined;
  }
}
