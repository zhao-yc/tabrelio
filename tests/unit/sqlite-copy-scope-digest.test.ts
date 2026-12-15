import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { installSqliteCopyScopeDigest, sqliteCopyScopeDigestExpression } from '../../src/engine/sqlite/copyScopeDigest';

it('复制范围摘要稳定保留行数、SQLite 存储类型、字段顺序和原始字节', () => {
  const db = new DatabaseSync(':memory:');
  try {
    installSqliteCopyScopeDigest(db);
    db.exec(`CREATE TABLE records(id INTEGER PRIMARY KEY, value);
      INSERT INTO records VALUES (1,9007199254740993),(2,CAST(X'C0AF' AS TEXT)),(3,NULL),(4,X'00FF'),(5,1.0),(6,1);`);
    const selected = (fields: string[], from = 'records') =>
      db.prepare('SELECT ' + sqliteCopyScopeDigestExpression(fields) + ' AS scope FROM ' + from).get()?.scope;
    const original = selected(['id', 'value']);
    expect(original).toMatch(/^6:[0-9a-f]{64}$/);
    expect(selected(['id', 'value'], '(SELECT * FROM records ORDER BY id DESC LIMIT -1)')).toBe(original);
    expect(selected(['value', 'id'])).not.toBe(original);
    expect(selected(['value'], 'records WHERE id=5')).not.toBe(selected(['value'], 'records WHERE id=6'));
    expect(selected(['value'], 'records WHERE id=99')).toBe('0:' + '0'.repeat(64));
    expect(selected(['value'], '(SELECT value FROM records WHERE id=6 UNION ALL SELECT value FROM records WHERE id=6)'))
      .toMatch(/^2:[0-9a-f]{64}$/);
    db.exec("UPDATE records SET value=CAST(X'C1AF' AS TEXT) WHERE id=2");
    expect(selected(['id', 'value'])).not.toBe(original);
    expect(selected(Array.from({ length: 1024 }, () => 'id'))).toMatch(/^6:[0-9a-f]{64}$/);
  } finally { db.close(); }
});

it('复制范围摘要核对超过结果网格单值预算的 BLOB', () => {
  const db = new DatabaseSync(':memory:');
  try {
    installSqliteCopyScopeDigest(db);
    db.exec('CREATE TABLE records(value)');
    const data = Buffer.alloc(2 * 1024 * 1024, 0x81);
    db.prepare('INSERT INTO records VALUES(?)').run(data);
    const read = db.prepare('SELECT ' + sqliteCopyScopeDigestExpression(['value']) + ' AS scope FROM records');
    const before = read.get()?.scope;
    expect(before).toMatch(/^1:[0-9a-f]{64}$/);
    data[data.length - 1] = 0x82;
    db.prepare('UPDATE records SET value=?').run(data);
    expect(read.get()?.scope).not.toBe(before);
  } finally { db.close(); }
});
