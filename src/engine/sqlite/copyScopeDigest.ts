import { createHash } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';

const partFunction = 'dbark_copy_scope_part_v1';
const rowsFunction = 'dbark_copy_scope_rows_v1';
const shaBytes = 32;

/** 按字段分组，避免宽表超过 SQLite 的函数参数上限。文本按原始字节参与校验。 */
export function sqliteCopyScopeDigestExpression(fields: readonly string[]): string {
  const parts: string[] = [];
  for (let start = 0; start < fields.length; start += 32) {
    const values = fields.slice(start, start + 32).flatMap(field => [
      'typeof(' + field + ')',
      "CASE typeof(" + field + ") WHEN 'text' THEN CAST(" + field + ' AS BLOB) ELSE ' + field + ' END',
    ]);
    parts.push(partFunction + '(' + values.join(', ') + ')');
  }
  return rowsFunction + '(' + parts.join(', ') + ')';
}

function copyCellBytes(type: SQLOutputValue, value: SQLOutputValue): Uint8Array {
  if ((type === 'text' || type === 'blob') && value instanceof Uint8Array) return value;
  if (type === 'null' && value === null) return Buffer.alloc(0);
  const numeric = Buffer.alloc(8);
  if (type === 'integer' && typeof value === 'bigint') numeric.writeBigInt64LE(value);
  else if (type === 'real' && typeof value === 'number') numeric.writeDoubleLE(value);
  else throw Error('SQLite 复制范围的原始存储类型不匹配');
  return numeric;
}

/** 摘要在私有 SQLite 连接中计算。逐行散列累加会保留重复次数，也不依赖扫描顺序。 */
export function installSqliteCopyScopeDigest(db: DatabaseSync): void {
  const options = { useBigIntArguments: true, directOnly: true, varargs: true };
  db.function(partFunction, { ...options, deterministic: true }, (...fields) => {
    if (!fields.length || fields.length % 2 !== 0) throw Error('SQLite 复制范围字段不完整');
    const hash = createHash('sha256');
    const length = Buffer.alloc(4);
    for (let index = 0; index < fields.length; index += 2) {
      const type = fields[index];
      if (typeof type !== 'string') throw Error('SQLite 复制范围字段缺少存储类型');
      const bytes = copyCellBytes(type, fields[index + 1]);
      length.writeUInt32LE(bytes.byteLength);
      hash.update(type).update(length).update(bytes);
    }
    return hash.digest();
  });
  db.aggregate<Buffer>(rowsFunction, {
    ...options,
    start: () => Buffer.alloc(8 + shaBytes),
    step(state, ...parts) {
      if (!parts.length) throw Error('SQLite 复制范围缺少字段摘要');
      const hash = createHash('sha256');
      for (const part of parts) {
        if (!(part instanceof Uint8Array) || part.byteLength !== shaBytes) throw Error('SQLite 复制范围字段摘要无效');
        hash.update(part);
      }
      const digest = hash.digest();
      let carry = 0;
      // 以 2^256 为模对每条记录的散列求和，避免列表排序及将记录发送到主进程。
      for (let index = shaBytes - 1; index >= 0; index--) {
        const sum = state[8 + index] + digest[index] + carry;
        state[8 + index] = sum & 0xff;
        carry = sum >>> 8;
      }
      state.writeBigUInt64LE(state.readBigUInt64LE() + 1n);
      return state;
    },
    result: state => state.readBigUInt64LE().toString() + ':' + state.subarray(8).toString('hex'),
  });
}
