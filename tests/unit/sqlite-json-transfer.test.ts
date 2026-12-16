import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SqliteJsonTransferReader, SqliteJsonTransferWriter } from '../../src/engine/sqlite/jsonTransfer';
import { convertSqliteJsonbCell } from '../../src/main/sqliteJsonb';
import { sqliteJsonbConvertSchema } from '../../src/shared/sqliteJsonb';

describe('SQLite JSONB 传输', () => {
  it('显式查看原生 JSONB 支持重复成员与歧义数字，转换受字段草稿上限约束', () => {
    const encode = (text: string) => convertSqliteJsonbCell(sqliteJsonbConvertSchema.parse({ action: 'encode', text }));
    const decode = (hex: string) => convertSqliteJsonbCell(sqliteJsonbConvertSchema.parse({
      action: 'decode', base64: Buffer.from(hex, 'hex').toString('base64'),
    }));
    expect(decode('33343536')).toEqual({ action: 'decode', text: '456' });
    const document = '{"n":1,"n":9007199254740993,"s":"😀","value":null}';
    const encoded = encode(document);
    if (encoded.action !== 'encode') throw Error('应返回完整十六进制草稿');
    expect(decode(encoded.hex)).toEqual({ action: 'decode', text: document });
    expect(() => encode('{n:1}')).toThrow('标准 JSON');
    expect(() => encode('"' + 'a'.repeat(32768) + '"')).toThrow('单元格编辑上限');
    expect(() => decode('00ff')).toThrow('不是有效的 SQLite JSONB');
    expect(sqliteJsonbConvertSchema.safeParse({ action: 'encode', text: '"\ud800"' }).success).toBe(false);
  });

  it('将标准 JSON 编码为原生 BLOB，保留数字原文及重复对象成员', () => {
    const db = new DatabaseSync(':memory:'), writer = new SqliteJsonTransferWriter();
    try {
      const read = db.prepare('SELECT typeof(value) AS storage, json_valid(value, 8) AS valid, json(value) AS text FROM (SELECT ? AS value)');
      for (const [document, expected] of [
        [' { "n": 1.23000e+30, "n": 9007199254740993, "s": "😀" } ', '{"n":1.23000e+30,"n":9007199254740993,"s":"😀"}'],
        ['null', 'null'],
        ['"null"', '"null"'],
        ['456', '456'],
      ]) {
        const encoded = writer.encode(document);
        expect(encoded).toBeDefined();
        expect(read.get(Buffer.from(encoded!, 'base64'))).toEqual({ storage: 'blob', valid: 1, text: expected });
      }
      for (const invalid of ['{', "{a:1}", '[0,]', '{}\0suffix', '"' + 'a'.repeat(65536) + '"'])
        expect(writer.encode(invalid)).toBeUndefined();
    } finally { writer.close(); db.close(); }
  });

  it('借助 SQLite 解码大整数和重复对象成员，区分 JSON null', () => {
    const db = new DatabaseSync(':memory:'), reader = new SqliteJsonTransferReader();
    try {
      const encode = db.prepare('SELECT jsonb(?) AS document');
      const bytes = (source: string) => Buffer.from(encode.get(source)!.document as Uint8Array).toString('base64');
      expect(reader.read(bytes('{ "n":1, "n":9007199254740993, "s":"😀" }'))).toBe('{"n":1,"n":9007199254740993,"s":"😀"}');
      expect(reader.read(bytes('null'))).toBe('null');
    } finally { reader.close(); db.close(); }
  });

  it('拒绝不完整的 JSONB、文本 BLOB 以及两种解释均合法的字节', () => {
    const reader = new SqliteJsonTransferReader();
    const bytes = (hex: string) => Buffer.from(hex, 'hex').toString('base64');
    try {
      expect(() => reader.read(bytes('1bff'))).toThrow('不是有效的 SQLite JSONB');
      expect(() => reader.read(bytes('7b7d'))).toThrow('不是有效的 SQLite JSONB');
      expect(() => reader.read(bytes('33343536'))).toThrow('无法确认来源格式');
    } finally { reader.close(); }
  });
});
