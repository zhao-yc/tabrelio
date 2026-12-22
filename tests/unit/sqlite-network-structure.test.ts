import { expect, test } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import type { SqliteNetworkStructureColumn } from '../../src/shared/sqliteNetworkStructure';
import { sqliteNetworkWidening } from '../../src/shared/sqliteNetworkColumnTypes';
import { compareSqliteNetworkStructure, postgresFieldActions, selectedSqliteNetworkChanges, sqliteNetworkFieldOptions, sqliteNetworkStructureDifferences,
  toggleSqliteNetworkField } from '../../src/renderer/sqliteNetworkStructure';
import { sqliteNetworkStructureZh as text } from '../../src/renderer/locales/sqliteNetworkStructure.zh-CN';

function local(declaredType: string, defaultSql: string | null = null, strict = false): SqliteColumnsInspectOutput {
  return {
    catalogueId: 'local', expiresAt: '2026-12-23T00:00:00Z', target: { connectionId: 'local', database: 'main', table: 'items' },
    columns: [{ name: '本地列', declaredType, defaultSql, primaryKey: 0, cid: 0, notNull: false, hidden: 0 }],
    tableSql: `CREATE TABLE items ("本地列" ${declaredType}${defaultSql === null ? '' : ' DEFAULT ' + defaultSql})${strict ? ' STRICT' : ''}`,
    relatedObjects: [], strict, withoutRowid: false, readOnly: false, capabilities: { alterNullability: true },
  };
}

function server(data: Partial<SqliteNetworkStructureColumn> = {}) {
  const field: SqliteNetworkStructureColumn = { name: 'remote', declaredType: 'integer', sqliteType: 'INTEGER', nullable: false,
    generated: false, hasDefault: true, primaryOrder: 0, canAlter: true, canAdd: true, sqliteDefault: { kind: 'integer', value: '42' }, ...data };
  return { fingerprint: '0'.repeat(64), columns: [field] };
}

const outbound = [{ source: '本地列', target: 'remote', key: false }];
const inbound = [{ source: 'remote', target: '本地列', key: false }];

test('异名配对按新容量核对整数默认值，取消扩容不连带提交其他属性', () => {
  const rows = compareSqliteNetworkStructure(local('INTEGER', '9007199254740993'), server(), 'source', outbound, 'postgresql');
  const [row] = rows;
  expect(sqliteNetworkStructureDifferences(rows)[0].changedProperties).toContain(text.capacity);
  expect(row.defaultNeedsType).toBe(true);
  let picked = toggleSqliteNetworkField(new Map(), row, 'default', true);
  expect(picked.size).toBe(0);
  picked = toggleSqliteNetworkField(picked, row, 'nullable', true);
  picked = toggleSqliteNetworkField(picked, row, 'type', true);
  picked = toggleSqliteNetworkField(picked, row, 'default', true);
  expect(selectedSqliteNetworkChanges(rows, picked, 'postgresql').alterations).toEqual([
    { name: 'remote', nullable: true, widen: 'integer', default: { storage: 'integer', literal: '9007199254740993' } },
  ]);
  picked = toggleSqliteNetworkField(picked, row, 'type', false);
  expect(selectedSqliteNetworkChanges(rows, picked, 'postgresql').alterations).toEqual([{ name: 'remote', nullable: true }]);
});

test('SQLite 仅改声明时保留目标属性，跨亲和性常量不得单独写入', () => {
  const rows = compareSqliteNetworkStructure(local('TEXT', "'7'"), server(), 'target', inbound, 'mysql');
  const [row] = rows;
  expect(row.defaultNeedsType).toBe(true);
  const picked = toggleSqliteNetworkField(new Map(), row, 'type', true);
  expect(selectedSqliteNetworkChanges(rows, picked, 'mysql').rebuilds).toEqual([{ column: '本地列', declaredType: 'INTEGER' }]);
  const mixed = toggleSqliteNetworkField(picked, row, 'default', true);
  expect(selectedSqliteNetworkChanges(rows, mixed, 'mysql').rebuilds).toEqual([
    { column: '本地列', declaredType: 'INTEGER', default: { kind: 'integer', value: '42' } },
  ]);
  const readonly = { ...local('TEXT'), readOnly: true };
  expect(compareSqliteNetworkStructure(readonly, server(), 'target', inbound, 'mysql')[0].rebuild).toBeUndefined();
});

test('SQLite 普通表和 STRICT 表分别用 REAL 与 ANY 承接浮点，生成列及主键不改类型', () => {
  const real = server({ declaredType: 'double precision', sqliteType: 'ANY', hasDefault: false, sqliteDefault: { kind: 'none' } });
  for (const strict of [false, true]) {
    const [row] = compareSqliteNetworkStructure(local('INTEGER', null, strict), real, 'target', inbound, 'postgresql');
    expect(row.rebuild?.declaredType).toBe(strict ? 'ANY' : 'REAL');
  }
  for (const special of [{ primaryOrder: 1 }, { generated: true }]) {
    const metadata = server({ ...special, canAlter: false, canAdd: false });
    expect(compareSqliteNetworkStructure(local('TEXT'), metadata, 'target', inbound, 'mysql')[0].rebuild).toBeUndefined();
    expect(compareSqliteNetworkStructure(local('INTEGER'), metadata, 'source', outbound, 'mysql')[0].networkAlter).toBeUndefined();
  }
});

test('保留网络库特殊声明，单独扩容按原始默认值重述 MySQL 大对象和单精度浮点', () => {
  for (const type of ['int unsigned', 'int(10) zerofill', 'tinyint(1)', 'float(6,2)', 'binary(4)', 'char(4)', 'decimal(20,4)', 'json'])
    expect(sqliteNetworkWidening(type, 'mysql')).toBeUndefined();
  for (const type of ['integer[]', 'numeric(38,2)', 'character(3)', 'text', 'real[]', 'money'])
    expect(sqliteNetworkWidening(type, 'postgresql')).toBeUndefined();
  const values = [
    { source: local('TEXT', "'新'"), declaredType: 'varchar(40)', sqliteType: 'TEXT', kind: 'text', value: '旧' },
    { source: local('REAL', '0.2'), declaredType: 'float', sqliteType: 'ANY', kind: 'real', value: Math.fround(0.1).toExponential() },
  ] as const;
  for (const { source, declaredType, sqliteType, kind, value } of values) {
    const metadata = server({ declaredType, sqliteType, sqliteDefault: { kind, value } });
    const rows = compareSqliteNetworkStructure(source, metadata, 'source', outbound, 'mysql');
    const picked = toggleSqliteNetworkField(new Map(), rows[0], 'type', true);
    expect(selectedSqliteNetworkChanges(rows, picked, 'mysql').alterations).toEqual([
      { name: 'remote', widen: kind, default: { storage: kind, literal: value } },
    ]);
    const [unknown] = compareSqliteNetworkStructure(source, server({ declaredType, sqliteType, sqliteDefault: undefined }),
      'source', outbound, 'mysql');
    expect(unknown.changes).toContain(text.unverifiedDefault);
    expect(sqliteNetworkFieldOptions(unknown, 'mysql').some(choice => choice.kind === 'type')).toBe(false);
  }
});

test('PostgreSQL 只扩容时保留单精度有效值，改选来源值仍计两个动作', () => {
  const value = Math.fround(0.1).toExponential();
  const metadata = server({ declaredType: 'real', sqliteType: 'ANY', sqliteDefault: { kind: 'real', value } });
  const rows = compareSqliteNetworkStructure(local('REAL', '0.2'), metadata, 'source', outbound, 'postgresql');
  const [row] = rows;
  const picked = toggleSqliteNetworkField(new Map(), row, 'type', true);
  expect(postgresFieldActions(row, picked.get('remote'))).toBe(2);
  expect(selectedSqliteNetworkChanges(rows, picked, 'postgresql').alterations).toEqual([
    { name: 'remote', widen: 'real', default: { storage: 'real', literal: value } },
  ]);
  const both = toggleSqliteNetworkField(picked, row, 'default', true);
  expect(postgresFieldActions(row, both.get('remote'))).toBe(2);
  expect(selectedSqliteNetworkChanges(rows, both, 'postgresql').alterations[0].default?.literal).toBe('2e-1');
});
