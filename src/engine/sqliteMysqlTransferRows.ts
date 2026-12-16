import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import { bufferJsonTransferRows, mysqlJsonTransferNormalizer } from './crossEngineJson';
import { addTransferRowDigest, type TransferRows, type TransferRowTable, type TransferValues } from './mysqlDataTransfer';
import { postgresMysqlColumn } from './postgresMysqlTransferRows';
import { readSqlitePostgresSnapshot, sqliteSnapshotTypedJson, type PostgresSqliteImportSource } from './postgres/sqliteImportSnapshot';
import type { StructureTaskContext } from './structureDefinition';

export interface SqliteMysqlSnapshot extends PostgresSqliteImportSource {
  schemaKey: string;
}

/** SQLite 按每行的实际存储类别转换，保留大整数和二进制；复用 MySQL 回读使用的编码。 */
export function sqliteMysqlValue(raw: string, name: string, target: TransferRowTable['columns'][number]): string {
  const value = raw.slice(1);
  if (target.typeName === 'JSON' && raw[0] !== 't')
    throw Error(`SQLite 字段「${name}」须为 JSON 文本或有效的 SQLite JSONB，才能写入目标字段「${target.name}」`);
  switch (raw[0]) {
    case 'i': return postgresMysqlColumn('20', name, target).convert(Buffer.from(value).toString('hex'));
    case 't': {
      const oid = target.typeName === 'DATE' ? '1082' : target.typeName === 'DATETIME' ? '1114' : '25';
      return postgresMysqlColumn(oid, name, target).convert(Buffer.from(value).toString('hex'));
    }
    case 'b': {
      const bytes = Buffer.from(value, 'base64');
      if (bytes.toString('base64') === value) return postgresMysqlColumn('17', name, target).convert(bytes.toString('hex'));
      break;
    }
    case 'r': {
      const number = Number(value);
      if (!Number.isFinite(number) || target.typeName === 'FLOAT' && !Object.is(number, Math.fround(number))) break;
      const bytes = Buffer.alloc(8);
      bytes.writeDoubleBE(number);
      return postgresMysqlColumn(target.typeName === 'FLOAT' ? '700' : '701', name, target).convert(bytes.toString('hex'));
    }
  }
  throw Error('SQLite 字段「' + name + '」的存储值无法完整写入目标字段「' + target.name + '」');
}

/** 按目标验证编码计算记录证据，读到文件末尾并校验原字节后才允许写入。 */
export async function readSqliteMysqlRows(snapshot: SqliteMysqlSnapshot, names: readonly string[], target: TransferRowTable, key: Buffer,
  context: StructureTaskContext, accept?: (row: TransferValues, bytes: number) => Promise<void>, typedJson?: readonly boolean[]): Promise<TransferRows> {
  const check = context.checkCancelled;
  const indices = names.map(name => {
    const index = snapshot.header.indexOf(name);
    if (index === -1) throw Error('SQLite 来源字段「' + name + '」已不存在');
    return index;
  });
  let records = 0, bytes = 0, sum = 0n;
  const buffer = bufferJsonTransferRows(mysqlJsonTransferNormalizer(context, target), async values => {
    const size = values.reduce((length, value) => length + (value?.length ?? 0) + 8, 0);
    bytes += size;
    if (size > limits.rowBytes || bytes > limits.bytes) throw Error('SQLite 转换后的记录超过传输上限');
    sum = addTransferRowDigest(sum, key, values);
    if (accept) await accept(values, size);
  });
  const jsonColumns = target.columns.map((column, index) => column.typeName === 'JSON' && !typedJson?.[index]);
  for await (const [row] of readSqlitePostgresSnapshot(snapshot, indices, check, jsonColumns)) {
    check();
    if (++records > limits.rows) throw Error('SQLite 转换后的记录超过传输上限');
    const values = row.map((raw, index) => raw === null ? null : typedJson?.[index]
      ? Buffer.from(sqliteSnapshotTypedJson(raw), 'utf8').toString('hex').toUpperCase()
      : sqliteMysqlValue(raw, names[index], target.columns[index]));
    await buffer.push(values);
  }
  await buffer.flush();
  return { records, bytes, digest: sum.toString(16) };
}
