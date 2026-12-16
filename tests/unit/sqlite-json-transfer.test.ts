import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { SqliteJsonTransferReader } from '../../src/engine/sqlite/jsonTransfer';

describe('SQLite JSONB 传输', () => {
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
