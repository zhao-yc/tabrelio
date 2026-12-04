import { describe, expect, it } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import { compareSqlitePrimaryKey } from '../../src/renderer/sqliteStructurePrimaryKeyCompare';

function catalogue(connectionId: string, tableSql: string, readOnly = false): SqliteColumnsInspectOutput {
  return {
    catalogueId: connectionId + '-catalogue', target: { connectionId, database: 'main', table: 'target' },
    columns: [
      { cid: 0, name: 'id', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 1, hidden: 0 },
      { cid: 1, name: 'tenant', declaredType: 'TEXT', notNull: false, defaultSql: null, primaryKey: 2, hidden: 0 },
    ],
    tableSql, relatedObjects: [], strict: false, withoutRowid: true,
    capabilities: { alterNullability: true }, readOnly, expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

describe('SQLite结构比较的主键', () => {
  it('按声明语义生成复合主键替换，并映射目标字段大小写', () => {
    const source = catalogue('source', 'CREATE TABLE target(id INTEGER, tenant TEXT, CONSTRAINT pk_target PRIMARY KEY (id DESC, tenant COLLATE NOCASE))');
    const target = catalogue('target', 'CREATE TABLE target(id INTEGER, tenant TEXT, CONSTRAINT pk_old PRIMARY KEY (id, tenant))');
    expect(compareSqlitePrimaryKey(source, target)).toEqual([{
      key: 'primary-key', name: 'pk_target', source: expect.objectContaining({ sql: 'CONSTRAINT pk_target PRIMARY KEY (id DESC, tenant COLLATE NOCASE)' }),
      target: expect.objectContaining({ sql: 'CONSTRAINT pk_old PRIMARY KEY (id, tenant)' }),
      edit: { kind: 'replace', expectedSql: 'CONSTRAINT pk_old PRIMARY KEY (id, tenant)', definition: {
        name: 'pk_target', location: 'table', columns: [{ column: 'id', order: 'DESC', collation: null }, { column: 'tenant', order: null, collation: 'NOCASE' }], conflict: null, autoIncrement: false,
      } },
    }]);
  });

  it('支持补建和删除主键，目标只读时保留不可执行差异', () => {
    const source = catalogue('source', 'CREATE TABLE target(id INTEGER PRIMARY KEY, tenant TEXT)', false);
    const target = catalogue('target', 'CREATE TABLE target(id INTEGER, tenant TEXT)', false);
    expect(compareSqlitePrimaryKey(source, target)[0].edit).toEqual({ kind: 'add', definition: {
      name: null, location: 'column', columns: [{ column: 'id', order: null, collation: null }], conflict: null, autoIncrement: false,
    } });
    const removed = compareSqlitePrimaryKey(target, source);
    expect(removed[0].edit).toEqual({ kind: 'remove', expectedSql: 'PRIMARY KEY' });
    expect(compareSqlitePrimaryKey(source, catalogue('target', 'CREATE TABLE target(id INTEGER, tenant TEXT)', true))[0].edit).toBeUndefined();
  });
});
