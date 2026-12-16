import { randomBytes } from 'node:crypto';
import { readVerifiedImportRecords } from '../engine/importNewTableSource';
import { addTransferRowDigest } from '../engine/transferRowDigest';
import type { SqliteTransferSnapshot } from '../engine/sqliteTransferSnapshot';
import { SqliteDriverError, type SqliteDriverSession } from '../engine/sqlite/session';
import { SqliteJsonTransferWriter } from '../engine/sqlite/jsonTransfer';
import type { SqliteValue } from '../engine/sqlite/protocol';
import { sqliteTableCreateDesignSchema, type SqliteDatabaseTableDraft } from '../shared/sqliteTableCreate';
import { convertSqliteImportValue, sqliteTableImportIssue, sqliteTableImportLimits, type SqliteTableImportMapping } from '../shared/sqliteTableImport';
import type { SqliteConnectionProfile } from '../shared/contracts';
import { quoteSqliteIdentifier as quote, sqliteExactTextProjection } from './sqliteTableBrowse';
import { assertSqliteImportSource, type SqliteTransferFile } from './sqliteTableImport';

type Kind = SqliteTableImportMapping['kind'];
export interface SqliteDatabaseCreatePlan {
  sourceName: string; fields: { source: string; name: string; kind: Kind }[];
  rows: number | null; insertSql?: string;
}
const storage: Record<Kind, 'TEXT' | 'INTEGER' | 'ANY' | 'BLOB'> = {
  text: 'TEXT', integer: 'INTEGER', boolean: 'INTEGER', real: 'ANY', 'blob-hex': 'BLOB', 'blob-base64': 'BLOB',
  jsonb: 'BLOB',
};
const fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
function insertSql(table: string, names: readonly string[], count: number) {
  const row = '(' + names.map(() => '?').join(', ') + ')';
  return 'INSERT INTO "main".' + quote(table) + ' (' + names.map(quote).join(', ') + ') VALUES ' + Array(count).fill(row).join(', ');
}

/** 保留原生存储类别。STRICT ANY 保留 REAL 的存储类型和浮点位，主键只来自明确选择。 */
export function planSqliteDatabaseCreate(draft: SqliteDatabaseTableDraft, snapshot: SqliteTransferSnapshot) {
  const selected: NonNullable<SqliteDatabaseTableDraft['fields']> = draft.fields ?? snapshot.sourceColumns.map(source => ({ source, target: source }));
  const kinds = new Map(snapshot.sourceColumns.map((source, index) => [source, snapshot.kinds[index]]));
  const fields = selected.map(({ source, target, jsonb }): SqliteDatabaseCreatePlan['fields'][number] => {
    const kind = kinds.get(source);
    if (!kind) throw Error('来源字段「' + source + '」已不存在，请重新选择');
    if (jsonb && kind !== 'text') throw Error('来源字段「' + source + '」不能转换为 SQLite JSONB');
    return { source, name: target, kind: jsonb ? 'jsonb' : kind };
  });
  const design = sqliteTableCreateDesignSchema.parse({
    name: draft.name, strict: true, withoutRowid: false, autoIncrement: false, indexes: [], foreignKeys: [],
    columns: fields.map(({ name, kind }, index) => ({ name, declaredType: storage[kind], nullable: !selected[index].primary, default: { kind: 'none' } })),
    primaryKey: selected.filter(field => field.primary).map(field => field.target),
  });
  const transfer: SqliteDatabaseCreatePlan = {
    sourceName: draft.source.table, fields, rows: draft.mode === 'data' ? snapshot.records : null,
    ...(draft.mode === 'data' && { insertSql: insertSql(draft.name, fields.map(field => field.name), 1) }),
  };
  return { design, transfer };
}

/** 预检与事务共用原字节、字段格式和绑定上限校验，转换结果始终按行释放。 */
export async function* readSqliteDatabaseCreateRows(plan: SqliteDatabaseCreatePlan,
  profile: SqliteConnectionProfile, file: SqliteTransferFile | undefined, check: () => void) {
  if (plan.rows === null) return;
  if (!file) throw Error('缺少已复核的数据库来源快照');
  const control = { check }, identity = await assertSqliteImportSource(file.path, profile, control);
  if (identity.device !== file.device || identity.inode !== file.inode || identity.size !== String(file.source.bytes))
    throw Error('SQLite 新表来源暂存的文件身份已变化');
  const sourceColumns = plan.fields.map(field => field.source);
  const writer = plan.fields.some(field => field.kind === 'jsonb') ? new SqliteJsonTransferWriter() : undefined;
  const encodeJsonb = writer && ((value: string) => writer.encode(value));
  let rows = 0;
  try {
    for await (const row of readVerifiedImportRecords({ format: 'json', encoding: 'utf8', strictEncoding: true,
      filePath: file.path, expectedSource: file.source, requiredColumns: sourceColumns }, check)) {
      check();
      if (++rows > plan.rows) throw Error('SQLite 新表来源记录数超过预览');
      const values = plan.fields.map(field => {
        const value = convertSqliteImportValue(row[field.source], field.kind, encodeJsonb);
        if (value !== undefined) return value;
        const reason = field.kind === 'jsonb' ? sqliteTableImportIssue('invalid-jsonb').message : '超过 SQLite 绑定上限或无法精确保留';
        throw Error(`第 ${rows} 条来源记录的字段「${field.source}」，${reason}`);
      });
      const size = Buffer.byteLength(JSON.stringify(values));
      if (size > sqliteTableImportLimits.rowBytes) throw Error('转换后的记录超过 SQLite 单行上限');
      yield { values, size };
    }
    await assertSqliteImportSource(file.path, profile, control, identity);
    if (rows !== plan.rows) throw Error('SQLite 新表来源记录数与预览不一致');
  } finally { writer?.close(); }
}

/** 在建表的同一写事务内耗尽私有来源文件，然后核对目标完整记录及原生存储值。 */
export async function writeSqliteDatabaseTable(driver: SqliteDriverSession, table: string, plan: SqliteDatabaseCreatePlan,
  profile: SqliteConnectionProfile, file: SqliteTransferFile | undefined, check: () => void): Promise<number> {
  if (plan.rows === null) return 0;
  const names = plan.fields.map(field => field.name);
  const key = randomBytes(32);
  let rows = 0, digest = 0n, batchBytes = 0, stage = '写入';
  const pending: SqliteValue[][] = [];
  async function flush() {
    if (!pending.length) return;
    check();
    const result = await driver.execute(insertSql(table, names, pending.length), { parameters: pending.flat() });
    if (result.statements.length !== 1 || result.statements[0].truncated || String(result.statements[0].changes) !== String(pending.length))
      throw Error('SQLite 目标实际插入行数与来源快照不一致');
    pending.length = 0;
    batchBytes = 0;
  }
  try {
    for await (const { values, size } of readSqliteDatabaseCreateRows(plan, profile, file, check)) {
      rows++;
      if (batchBytes + size > sqliteTableImportLimits.rowBytes || pending.length * names.length + names.length > 1024) await flush();
      pending.push(values);
      batchBytes += size;
      digest = addTransferRowDigest(digest, key, values);
    }
    await flush();
    stage = '回读';
    const rowid = ['rowid', '_rowid_', 'oid'].find(name => !names.some(column => fold(column) === name));
    const data = names.map(name => sqliteExactTextProjection(quote(name)));
    // 同一事务内对新表分页。全部 rowid 别名被占用时按完整目标字段排序。
    const select = 'SELECT ' + (rowid ? quote(rowid) + ', ' : '') + data.join(', ') + ' FROM "main".' + quote(table);
    const limit = 16;
    let actual = 0, actualDigest = 0n, after: SqliteValue | undefined;
    while (true) {
      check();
      let count = 0;
      const range = rowid
        ? (after === undefined ? '' : ' WHERE ' + quote(rowid) + ' > ?') + ' ORDER BY ' + quote(rowid) + ' LIMIT ?'
        : ' ORDER BY ' + names.map(name => quote(name) + ' COLLATE BINARY').join(', ') + ' LIMIT ? OFFSET ?';
      const parameters: SqliteValue[] = rowid
        ? [...(after === undefined ? [] : [after]), { type: 'integer', value: String(limit) }]
        : [{ type: 'integer', value: String(limit) }, { type: 'integer', value: String(actual) }];
      const result = await driver.execute(select + range, {
        parameters, maxRows: limit, maxBytes: 32 * 1024 * 1024,
        onBatch(batch) {
          check();
          for (const row of batch.rows) {
            if (row.length !== names.length + (rowid ? 1 : 0) || ++actual > rows) throw Error('SQLite 新表回读超出已核对的记录范围');
            count++;
            if (rowid) after = row[0];
            actualDigest = addTransferRowDigest(actualDigest, key, rowid ? row.slice(1) : row);
          }
        },
      });
      if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== count)
        throw Error('SQLite 新表回读未确认全部记录');
      if (count < limit) break;
    }
    if (actual !== rows || actualDigest !== digest) throw Error('SQLite 新表实际存储值与来源快照不一致');
    return actual;
  } catch (reason) {
    if (reason instanceof SqliteDriverError) throw Error('SQLite 新表' + stage + '失败（' + reason.code + '）');
    throw reason;
  } finally { key.fill(0); }
}
