import { describe, expect, it } from 'vitest';
import { compareSqliteColumns, sqliteStructureColumnActions, sqliteStructureColumnOrder, sqliteStructureColumnRebuildChanges, sqliteStructureColumnRenames } from '../../src/renderer/sqliteStructureColumnsCompare';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';

function catalogue(connectionId: string, table: string, generated: string, storage: 'VIRTUAL' | 'STORED' | 'ORDINARY'): SqliteColumnsInspectOutput {
  const tableSql = storage === 'ORDINARY' ? `CREATE TABLE "${table}"(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER)` :
    `CREATE TABLE "${table}"(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER GENERATED ALWAYS AS (${generated}) ${storage})`;
  return {
    catalogueId: connectionId + '-catalogue', target: { connectionId, database: 'main', table },
    columns: [
      { cid: 0, name: 'id', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 1, hidden: 0 },
      { cid: 1, name: 'qty', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 0, hidden: 0 },
      { cid: 2, name: 'computed', declaredType: 'INTEGER', notNull: false, defaultSql: null, primaryKey: 0, hidden: storage === 'STORED' ? 3 : storage === 'VIRTUAL' ? 2 : 0 },
    ],
    tableSql, relatedObjects: [], strict: false, withoutRowid: false,
    capabilities: { alterNullability: true }, readOnly: connectionId === 'source', expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

describe('SQLite结构比较的已有生成列', () => {
  it('公式或存储方式变化会生成完整生成列重建补丁', () => {
    const differences = compareSqliteColumns(catalogue('source', 'source_table', 'qty * 3', 'STORED'), catalogue('target', 'target_table', 'qty * 2', 'VIRTUAL'));
    const computed = differences.find(value => value.name === 'computed');
    expect(computed?.rebuild).toEqual({ column: 'computed', generation: {
      declaredType: 'INTEGER', nullable: true, generation: { storage: 'stored', expression: 'qty * 3' },
    } });
    expect(computed?.source).toContain('qty * 3');
    expect(computed?.target).toContain('qty * 2');
  });

  it('来源生成列可将目标普通列标记为生成定义重建', () => {
    const differences = compareSqliteColumns(catalogue('source', 'source_table', 'qty * 3', 'STORED'), catalogue('target', 'target_table', '', 'ORDINARY'));
    expect(differences.find(value => value.name === 'computed')?.rebuild).toEqual({ column: 'computed', generation: {
      declaredType: 'INTEGER', nullable: true, generation: { storage: 'stored', expression: 'qty * 3' },
    } });
  });

  it('来源普通列可将目标生成列转换为普通列定义重建', () => {
    const differences = compareSqliteColumns(catalogue('source', 'source_table', '', 'ORDINARY'), catalogue('target', 'target_table', 'qty * 2', 'VIRTUAL'));
    expect(differences.find(value => value.name === 'computed')?.rebuild).toEqual({ column: 'computed', ordinary: {
      declaredType: 'INTEGER', nullable: true, default: { kind: 'none' },
    } });
  });
});

describe('SQLite 字段顺序同步', () => {
  it('保持目标独有列的槽位及原大小写，按相对源顺序穿插已选新增列', () => {
    expect(sqliteStructureColumnOrder(['note', 'new_name', 'id', 'only_source', 'payload'], ['ID', 'local', 'payload', 'NOTE'], [
      { name: 'new_name', declaredType: 'TEXT', nullable: true, default: { kind: 'none' } },
    ])).toEqual(['NOTE', 'local', 'new_name', 'ID', 'payload']);
  });

  it('源端独有字段未选新增时不产生同序的重排计划', () => {
    expect(sqliteStructureColumnOrder(['id', 'only_source', 'note'], ['ID', 'local', 'NOTE'])).toBeUndefined();
  });
});

describe('SQLite 普通列排序规则同步', () => {
  it('排序规则与可空性一起重建，不能误走仅改可空性的 ALTER', () => {
    const source = catalogue('source', 'inventory', '', 'ORDINARY');
    source.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER, computed TEXT NOT NULL COLLATE RTRIM)';
    source.columns[2] = { ...source.columns[2], declaredType: 'TEXT', notNull: true };
    const target = catalogue('target', 'inventory', '', 'ORDINARY');
    target.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER, computed TEXT)';
    target.columns[2] = { ...target.columns[2], declaredType: 'TEXT' };
    const [change] = compareSqliteColumns(source, target);
    expect(change.action).toBeUndefined();
    expect(change.rebuild).toEqual({ column: 'computed', collation: 'RTRIM', notNull: true });
  });

  it('带 UNIQUE 的普通字段可同步有效规则，并忽略最终 COLLATE 的摆放位置', () => {
    const source = catalogue('source', 'inventory', '', 'ORDINARY');
    const target = catalogue('target', 'inventory', '', 'ORDINARY');
    source.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER COLLATE NOCASE CONSTRAINT uq UNIQUE)';
    target.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER CONSTRAINT uq UNIQUE)';
    expect(compareSqliteColumns(source, target)[0].rebuild).toEqual({ column: 'computed', collation: 'NOCASE' });
    target.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER CONSTRAINT uq UNIQUE COLLATE "NOCASE")';
    expect(compareSqliteColumns(source, target)).toEqual([]);
    expect(compareSqliteColumns(source, { ...target, tableSql: target.tableSql.replace('uq UNIQUE', 'uq UNIQUE ON CONFLICT FAIL') })).toHaveLength(1);
  });
});

describe('SQLite结构比较的手动异名字段配对', () => {
  it('只合并显式对应的新增和删除差异，配对过的列只领取一次重命名', () => {
    const inspected = [
      { name: 'SKU', source: 'SKU TEXT UNIQUE' },
      { name: 'caption', source: 'caption TEXT' },
      { name: 'old_sku', target: 'old_sku TEXT UNIQUE' },
      { name: 'retired', target: 'retired TEXT' },
      { name: 'shared', source: 'shared INT', target: 'shared TEXT' },
    ];
    const pairs = new Map([['SKU', 'old_sku'], ['caption', 'old_sku'], ['shared', 'retired']]);
    expect(sqliteStructureColumnRenames(inspected, pairs)).toEqual([
      { name: 'SKU', source: 'SKU TEXT UNIQUE', target: 'old_sku TEXT UNIQUE',
        action: { kind: 'rename', name: 'old_sku', newName: 'SKU' } },
      inspected[1], inspected[3], inspected[4],
    ]);
    expect(sqliteStructureColumnRenames(inspected, new Map())).toBe(inspected);
  });

  it('异名普通字段只在原生版本支持时提供可空性，且修改使用新字段名', () => {
    const source = catalogue('source', 'source_table', '', 'ORDINARY');
    const target = catalogue('target', 'target_table', '', 'ORDINARY');
    source.columns[2] = { ...source.columns[2], name: 'caption', notNull: true };
    source.tableSql = source.tableSql.replace('computed INTEGER', 'caption INTEGER NOT NULL');
    const pair = new Map([['caption', 'computed']]);
    const paired = () => sqliteStructureColumnRenames(compareSqliteColumns(source, target), pair).find(row => row.name === 'caption')!;
    const rename = { kind: 'rename', name: 'computed', newName: 'caption' };
    expect(sqliteStructureColumnActions(paired())).toEqual([rename]);
    expect(sqliteStructureColumnActions(paired(), true)).toEqual([rename, { kind: 'nullable', name: 'caption', nullable: false }]);
    target.capabilities.alterNullability = false;
    expect(sqliteStructureColumnActions(paired(), true)).toEqual([rename]);
  });

  it('异名字段可独立选择移除默认值，复制仍使用目标原名', () => {
    const source = catalogue('source', 'source_table', '', 'ORDINARY');
    const target = catalogue('target', 'target_table', '', 'ORDINARY');
    source.columns[2] = { ...source.columns[2], name: 'caption', notNull: true };
    source.tableSql = source.tableSql.replace('computed INTEGER', 'caption INTEGER NOT NULL');
    target.columns[2] = { ...target.columns[2], defaultSql: '17' };
    target.tableSql = target.tableSql.replace('computed INTEGER', 'computed INTEGER DEFAULT 17');
    const pair = new Map([['caption', 'computed']]);
    const row = sqliteStructureColumnRenames(compareSqliteColumns(source, target), pair).find(item => item.name === 'caption')!;
    expect(sqliteStructureColumnRebuildChanges(row)).toEqual([]);
    expect(sqliteStructureColumnRebuildChanges(row, new Set(['default']))).toEqual([{ column: 'computed', default: { kind: 'none' } }]);
    expect(sqliteStructureColumnRebuildChanges(row, new Set(['default', 'nullable']))).toEqual([{ column: 'computed', default: { kind: 'none' }, notNull: true }]);
  });

  it('异名字段的空声明类型和排序规则可独立选择，STRICT 目标不提供无类型选项', () => {
    const source = catalogue('source', 'source_table', '', 'ORDINARY');
    const target = catalogue('target', 'target_table', '', 'ORDINARY');
    source.columns[2] = { ...source.columns[2], name: 'caption', declaredType: '' };
    source.tableSql = source.tableSql.replace('computed INTEGER', 'caption COLLATE NOCASE');
    const pair = new Map([['caption', 'computed']]);
    const preview = () => sqliteStructureColumnRenames(compareSqliteColumns(source, target), pair).find(item => item.name === 'caption')!;
    expect(sqliteStructureColumnRebuildChanges(preview(), new Set(['declaredType']))).toEqual([{ column: 'computed', declaredType: '' }]);
    expect(sqliteStructureColumnRebuildChanges(preview(), new Set(['collation']))).toEqual([{ column: 'computed', collation: 'NOCASE' }]);
    target.strict = true;
    target.tableSql += ' STRICT';
    expect(sqliteStructureColumnRebuildChanges(preview(), new Set(['declaredType', 'collation']))).toEqual([{ column: 'computed', collation: 'NOCASE' }]);
  });

  it('原生重命名加上的字段名引号不产生额外结构差异', () => {
    const source = catalogue('source', 'inventory', '', 'ORDINARY');
    const target = catalogue('target', 'inventory', '', 'ORDINARY');
    source.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER UNIQUE, computed INTEGER)';
    target.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, "QTY" INTEGER UNIQUE, computed INTEGER)';
    target.columns[1] = { ...target.columns[1], name: 'QTY' };
    expect(compareSqliteColumns(source, target)).toEqual([]);
  });

  it('外键父字段改名后只忽略引用标识符的引号与 ASCII 大小写', () => {
    const source = catalogue('source', 'inventory', '', 'ORDINARY');
    const target = catalogue('target', 'inventory', '', 'ORDINARY');
    source.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, qty INTEGER REFERENCES parent(code), computed INTEGER)';
    target.tableSql = 'CREATE TABLE inventory(id INTEGER PRIMARY KEY, "qty" INTEGER REFERENCES "PARENT"("CODE"), computed INTEGER)';
    expect(compareSqliteColumns(source, target)).toEqual([]);
    target.tableSql = target.tableSql.replace('"CODE"', '"backup"');
    expect(compareSqliteColumns(source, target)).toMatchObject([{ name: 'qty' }]);
  });
});
