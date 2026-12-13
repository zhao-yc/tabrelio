import { describe, expect, it } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import { compareSqliteChecks } from '../../src/renderer/sqliteStructureChecksCompare';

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

describe('SQLite结构比较的CHECK约束', () => {
  it('按名称生成替换和删除补丁，并保留准确原声明SQL', () => {
    const source = catalogue('source', 'CREATE TABLE "target"(id INTEGER, qty INTEGER, CONSTRAINT ck_qty CHECK (qty >= 0))');
    const target = catalogue('target', 'CREATE TABLE "target"(id INTEGER, qty INTEGER, CONSTRAINT ck_qty CHECK (qty > 0), CONSTRAINT ck_old CHECK (id > 0))');
    expect(compareSqliteChecks(source, target)).toEqual([
      { key: 'check:0', name: 'ck_qty', source: 'CONSTRAINT ck_qty CHECK (qty >= 0)', target: 'CONSTRAINT ck_qty CHECK (qty > 0)', edit: {
        kind: 'replace', ordinal: 0, expectedSql: 'CONSTRAINT ck_qty CHECK (qty > 0)', definition: { location: 'table', name: 'ck_qty', expression: 'qty >= 0' },
      } },
      { key: 'check:drop-1', name: 'ck_old', target: 'CONSTRAINT ck_old CHECK (id > 0)', edit: { kind: 'remove', ordinal: 1, expectedSql: 'CONSTRAINT ck_old CHECK (id > 0)' } },
    ]);
  });

  it('来源新增CHECK生成新增定义，复杂旧冲突子句不生成可执行补丁', () => {
    const source = catalogue('source', 'CREATE TABLE "target"(id INTEGER, qty INTEGER, CONSTRAINT ck_qty CHECK (qty >= 0) ON CONFLICT FAIL)');
    const target = catalogue('target', 'CREATE TABLE "target"(id INTEGER, qty INTEGER)');
    expect(compareSqliteChecks(source, target)).toEqual([{ key: 'check:add-0', name: 'ck_qty', source: 'CONSTRAINT ck_qty CHECK (qty >= 0) ON CONFLICT FAIL', target: undefined }]);
  });

  it('行内检查约束绑定共有字段并标出表达式中引用的缺列', () => {
    const source = catalogue('source', 'CREATE TABLE target(id INTEGER CHECK(qty>0), qty INTEGER)');
    const target = { ...catalogue('target', 'CREATE TABLE target(ID INTEGER)'), columns: [{ ...source.columns[0], name: 'ID' }] };
    expect(compareSqliteChecks(source, target, [])[0].edit).toBeUndefined();
    expect(compareSqliteChecks(source, target, ['qty'])[0]).toMatchObject({ dependencyKey: 'check:0', requiredColumns: ['qty'],
      edit: { kind: 'add', definition: { location: 'column', column: 'ID', expression: 'qty>0' } } });
  });
});
