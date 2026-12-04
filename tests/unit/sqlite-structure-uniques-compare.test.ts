import { describe, expect, it } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import { compareSqliteUniques } from '../../src/renderer/sqliteStructureUniquesCompare';

function catalogue(connectionId: string, tableSql: string): SqliteColumnsInspectOutput {
  return {
    catalogueId: connectionId + '-catalogue', target: { connectionId, database: 'main', table: 'target' },
    columns: [
      { cid: 0, name: 'id', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 0, hidden: 0 },
      { cid: 1, name: 'qty', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 0, hidden: 0 },
    ],
    tableSql, relatedObjects: [], strict: false, withoutRowid: false,
    capabilities: { alterNullability: true }, readOnly: connectionId === 'source', expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

describe('SQLite结构比较的UNIQUE约束', () => {
  it('按名称生成替换和删除补丁，并保留字段排序与冲突策略', () => {
    const source = catalogue('source', 'CREATE TABLE "target"(id INTEGER, qty INTEGER, CONSTRAINT uq_qty UNIQUE(qty DESC) ON CONFLICT FAIL)');
    const target = catalogue('target', 'CREATE TABLE "target"(id INTEGER, qty INTEGER, CONSTRAINT uq_qty UNIQUE(qty ASC), CONSTRAINT uq_old UNIQUE(id))');
    expect(compareSqliteUniques(source, target)).toEqual([
      { key: 'unique:0', name: 'uq_qty', source: 'CONSTRAINT uq_qty UNIQUE(qty DESC) ON CONFLICT FAIL', target: 'CONSTRAINT uq_qty UNIQUE(qty ASC)', edit: {
        kind: 'replace', ordinal: 0, expectedSql: 'CONSTRAINT uq_qty UNIQUE(qty ASC)', definition: {
          location: 'table', name: 'uq_qty', columns: [{ column: 'qty', collation: null, order: 'DESC' }], conflict: 'FAIL',
        },
      } },
      { key: 'unique:drop-1', name: 'uq_old', target: 'CONSTRAINT uq_old UNIQUE(id)', edit: { kind: 'remove', ordinal: 1, expectedSql: 'CONSTRAINT uq_old UNIQUE(id)' } },
    ]);
  });

  it('来源新增行内唯一约束生成新增定义', () => {
    const source = catalogue('source', 'CREATE TABLE "target"(id INTEGER UNIQUE, qty INTEGER)');
    const target = catalogue('target', 'CREATE TABLE "target"(id INTEGER, qty INTEGER)');
    expect(compareSqliteUniques(source, target)).toEqual([{ key: 'unique:add-0', name: '匿名唯一约束 #1', source: 'UNIQUE', target: undefined,
      edit: { kind: 'add', definition: { location: 'column', name: null, columns: [{ column: 'id', collation: null, order: null }], conflict: null } } }]);
  });
});
