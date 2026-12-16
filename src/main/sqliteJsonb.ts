import { SqliteJsonTransferReader, SqliteJsonTransferWriter } from '../engine/sqlite/jsonTransfer';
import { sqliteJsonbConvertOutputSchema, sqliteJsonbErrors, type SqliteJsonbConvertInput, type SqliteJsonbConvertOutput } from '../shared/sqliteJsonb';
import { sqliteTableEditLimits } from '../shared/sqliteTableEdit';

/** 本地转换只操作独立内存库，转换结果仍由原表格草稿的权限和写入事务接收。 */
export function convertSqliteJsonbCell(input: SqliteJsonbConvertInput): SqliteJsonbConvertOutput {
  if (input.action === 'decode') {
    const reader = new SqliteJsonTransferReader();
    try {
      return sqliteJsonbConvertOutputSchema.parse({ action: 'decode', text: reader.read(input.base64, 'native') });
    } finally { reader.close(); }
  }
  const writer = new SqliteJsonTransferWriter();
  try {
    const base64 = writer.encode(input.text);
    if (base64 === undefined) throw Error(sqliteJsonbErrors.invalid);
    const hex = Buffer.from(base64, 'base64').toString('hex');
    if (hex.length > sqliteTableEditLimits.valueUnits) throw Error(sqliteJsonbErrors.limit);
    return sqliteJsonbConvertOutputSchema.parse({ action: 'encode', hex });
  } finally { writer.close(); }
}
