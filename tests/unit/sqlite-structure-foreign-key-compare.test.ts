import { describe, expect, it } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import { compareSqliteForeignColumnAdditions, compareSqliteForeignKeys } from '../../src/renderer/sqliteStructureForeignKeyCompare';
import { compareSqliteColumns } from '../../src/renderer/sqliteStructureColumnsCompare';

function catalogue(connectionId: string, tableSql: string, readOnly = false): SqliteColumnsInspectOutput {
  return {
    catalogueId: connectionId + '-catalogue', target: { connectionId, database: 'main', table: 'child' },
    columns: [
      { cid: 0, name: 'parent_id', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 0, hidden: 0 },
      { cid: 1, name: 'note', declaredType: 'TEXT', notNull: false, defaultSql: null, primaryKey: 0, hidden: 0 },
    ],
    tableSql, relatedObjects: [{ type: 'table', name: 'parent', table: 'parent', sql: 'CREATE TABLE parent(id INTEGER PRIMARY KEY)' }],
    strict: false, withoutRowid: false, capabilities: { alterNullability: true }, readOnly, expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

describe('SQLite结构比较的外键', () => {
  it('按声明序号生成替换并绑定自引用目标表', () => {
    const source = catalogue('source', 'CREATE TABLE child(parent_id INTEGER REFERENCES parent(id) ON DELETE CASCADE, note TEXT)');
    const target = catalogue('target', 'CREATE TABLE child(parent_id INTEGER REFERENCES parent(id) ON DELETE RESTRICT, note TEXT)');
    expect(compareSqliteForeignKeys(source, target)).toEqual([{
      key: 'foreign:0', name: '匿名外键 #1', source: expect.objectContaining({ onDelete: 'CASCADE' }), target: expect.objectContaining({ onDelete: 'RESTRICT' }),
      edit: { kind: 'replace', ordinal: 0, expectedSql: 'REFERENCES parent(id) ON DELETE RESTRICT', definition: {
        name: null, columns: ['parent_id'], referencedTable: 'parent', referencedColumns: ['id'], onDelete: 'CASCADE', onUpdate: 'NO ACTION', deferral: 'not-deferrable',
      } },
    }]);
  });

  it('支持新增和删除，并对不支持的MATCH声明保持只读差异', () => {
    const source = catalogue('source', 'CREATE TABLE child(parent_id INTEGER, note TEXT, FOREIGN KEY(parent_id) REFERENCES parent(id))');
    const target = catalogue('target', 'CREATE TABLE child(parent_id INTEGER, note TEXT)');
    expect(compareSqliteForeignKeys(source, target)[0].edit).toEqual({ kind: 'add', definition: {
      name: null, columns: ['parent_id'], referencedTable: 'parent', referencedColumns: ['id'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION', deferral: 'not-deferrable',
    } });
    expect(compareSqliteForeignKeys(target, source)[0].edit).toEqual({ kind: 'remove', ordinal: 0, expectedSql: 'FOREIGN KEY(parent_id) REFERENCES parent(id)' });
    const unsupported = catalogue('source', 'CREATE TABLE child(parent_id INTEGER REFERENCES parent(id) MATCH custom, note TEXT)');
    expect(compareSqliteForeignKeys(unsupported, target)[0].edit).toBeUndefined();
  });

  it('按多表配对改绑同名原引用，并在复比中确认异名配对一致', () => {
    const source = { ...catalogue('source', 'CREATE TABLE child(parent_id INTEGER REFERENCES parent_old(id), note TEXT)'), relatedObjects: [{ type: 'table' as const, name: 'parent_old', table: 'parent_old', sql: 'CREATE TABLE parent_old(id INTEGER PRIMARY KEY)' }] };
    const target = { ...catalogue('target', source.tableSql), relatedObjects: [...source.relatedObjects, { type: 'table' as const, name: 'parent_new', table: 'parent_new', sql: 'CREATE TABLE parent_new(id INTEGER PRIMARY KEY)' }] };
    const pairs = new Map([['parent_old', 'parent_new']]);
    expect(compareSqliteForeignKeys(source, target, pairs)[0].edit).toMatchObject({ kind: 'replace', definition: { referencedTable: 'parent_new' } });
    expect(compareSqliteForeignKeys(source, { ...target, tableSql: 'CREATE TABLE child(parent_id INTEGER, note TEXT, FOREIGN KEY(parent_id) REFERENCES parent_new(id))' }, pairs)).toEqual([]);
  });

  it('保留缺列的外键依赖及待补建的异名父表，其他约束仍阻止拆分', () => {
    const source = catalogue('source', 'CREATE TABLE child(parent_id INTEGER CONSTRAINT incoming REFERENCES parent, note TEXT)');
    const target = { ...catalogue('target', 'CREATE TABLE child(note TEXT)'), columns: [source.columns[1]], relatedObjects: [] };
    const compare = (left: SqliteColumnsInspectOutput) => compareSqliteForeignColumnAdditions(left, target, compareSqliteColumns(left, target));
    expect(compare(source)[0]).toMatchObject({ name: 'parent_id', action: undefined,
      addition: { name: 'parent_id', declaredType: 'INTEGER', default: { kind: 'none' } }, requiredForeignKeys: ['foreign:0'] });
    const parents = new Map([['parent', { source: 'parent', target: 'new_parent' }]]);
    expect(compareSqliteForeignKeys(source, target, undefined, { columns: ['parent_id'], parents })[0]).toMatchObject({
      edit: { kind: 'add', definition: { name: 'incoming', columns: ['parent_id'], referencedTable: 'new_parent', referencedColumns: [] } },
      requiredColumns: ['parent_id'], requiredParent: { source: 'parent', target: 'new_parent' },
    });
    expect(compareSqliteForeignKeys(source, target, undefined, { columns: [], parents })[0].edit).toBeUndefined();
    expect(compare({ ...source, tableSql: 'CREATE TABLE child(parent_id INTEGER REFERENCES parent CHECK(parent_id > 0), note TEXT)' })[0].addition).toBeUndefined();
  });
});
