import { expect, test } from 'vitest';
import type { SqliteColumnsInspectOutput } from '../../src/shared/sqliteColumns';
import type { SqliteNetworkStructureColumn } from '../../src/shared/sqliteNetworkStructure';
import { sqliteNetworkWidening } from '../../src/shared/sqliteNetworkColumnTypes';
import { compareSqliteNetworkStructure, postgresFieldActions, reboundNetworkFields, resumeNetworkComparison, selectedSqliteNetworkChanges, sqliteNetworkFieldActions, sqliteNetworkFieldOptions, sqliteNetworkStructureDifferences,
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

test('仅显式配对可勾选 SQLite 改名，单选不触发重建，与类型变更合并按旧名重建再改名', () => {
  const db = local('TEXT');
  const [row] = compareSqliteNetworkStructure(db, server(), 'target', inbound, 'mysql');
  expect(sqliteNetworkFieldOptions(row, 'mysql')).toContainEqual({ kind: 'rename', label: text.renameTo('remote') });
  const picked = toggleSqliteNetworkField(new Map(), row, 'rename', true);
  const plan = selectedSqliteNetworkChanges([row], picked, 'mysql');
  expect(plan.renames).toEqual([{ kind: 'rename', name: '本地列', newName: 'remote' }]);
  expect(plan.rebuilds).toEqual([]);
  expect(sqliteNetworkFieldActions(row, picked.get('本地列'), 'target', 'mysql')).toBe(1);
  const both = toggleSqliteNetworkField(picked, row, 'type', true);
  expect(sqliteNetworkFieldActions(row, both.get('本地列'), 'target', 'mysql')).toBe(2);
  expect(selectedSqliteNetworkChanges([row], both, 'mysql')).toMatchObject({
    renames: plan.renames, rebuilds: [{ column: '本地列', declaredType: 'INTEGER' }],
  });
  expect(compareSqliteNetworkStructure(db, server(), 'target', [], 'mysql').some(r => r.rename)).toBe(false);
  expect(compareSqliteNetworkStructure({ ...db, readOnly: true }, server(), 'target', inbound, 'mysql')[0].rename).toBeUndefined();
  db.columns.push({ ...db.columns[0], name: 'REMOTE', cid: 1 });
  expect(compareSqliteNetworkStructure(db, server(), 'target', inbound, 'mysql')[0].rename).toBeUndefined();
});

test('网络库改名按目标规则核对名称，改名和扩容各自可选且准确计数', () => {
  for (const family of ['mysql', 'postgresql'] as const) {
    const db = local('INTEGER');
    const metadata = server({ declaredType: family === 'postgresql' ? 'integer' : 'int' });
    const [row] = compareSqliteNetworkStructure(db, metadata, 'source', outbound, family);
    const picked = toggleSqliteNetworkField(new Map(), row, 'rename', true);
    expect(selectedSqliteNetworkChanges([row], picked, family).alterations).toEqual([{ name: 'remote', renameTo: '本地列' }]);
    const both = toggleSqliteNetworkField(picked, row, 'type', true);
    expect(sqliteNetworkFieldActions(row, both.get('remote'), 'source', family)).toBe(family === 'mysql' ? 1 : 2);
    expect(selectedSqliteNetworkChanges([row], both, family).alterations).toEqual([{ name: 'remote', renameTo: '本地列', widen: 'integer' }]);
    metadata.columns.push({ ...metadata.columns[0], name: '本地列' });
    expect(compareSqliteNetworkStructure(db, metadata, 'source', outbound, family)[0].networkAlter?.renameTo).toBeUndefined();
    db.columns[0].name = 'Remote';
    const [alias] = compareSqliteNetworkStructure(db, server(), 'source', [{ ...outbound[0], source: 'Remote' }], family);
    expect(alias.networkAlter?.renameTo).toBe(family === 'mysql' ? undefined : 'Remote');
  }
});

test('改名按核验顺序更新目标映射和筛选，保留来源、匹配键、筛选分组和未涉及列', () => {
  const next = reboundNetworkFields([{ name: 'remote', newName: 'temp' }, { name: 'temp', newName: '最终列' }]);
  const fields = [{ source: 'remote', target: 'remote', key: true }, { source: '另一列', target: 'REMOTE', key: false }];
  expect(next.mapping(fields)).toEqual([{ source: 'remote', target: '最终列', key: true }, fields[1]]);
  const rule = { column: 'remote', group: 'g1', value: 'remote' };
  expect(next.filters([rule])).toEqual([{ column: '最终列', group: 'g1', value: 'remote' }]);
  expect(fields[0].target).toBe('remote');
  expect(rule.column).toBe('remote');
});

test('字段和索引多次换向后按实际库回填两边的改名，不把同名列或临时配对串到另一端', () => {
  const pairs = [{ source: '旧名', target: '旧名', key: true }, { source: '内容', target: 'value', key: false },
    { source: '分区', target: 'region', key: true }];
  const renames = {
    sqlite: [{ name: '旧名', newName: '临时' }, { name: '临时', newName: '编号' }],
    network: [{ name: '旧名', newName: 'id' }, { name: '临时', newName: 'other' }],
  };
  const switched = resumeNetworkComparison('source', { sqliteSide: 'target', renames });
  const reversed = [{ source: 'id', target: '编号', key: true }, { source: 'value', target: '内容', key: false },
    { source: 'region', target: '分区', key: true }];
  expect(switched.mapping(pairs)).toEqual(reversed);
  const rules = [{ column: '旧名', enabled: false, value: '旧名' }, { column: '临时', enabled: true, value: '编号' }];
  expect(switched.networkRules(rules)).toEqual([{ ...rules[0], column: 'id' }, { ...rules[1], column: 'other' }]);
  expect(switched.sqliteFilters(rules)).toEqual([{ ...rules[0], column: '编号' }, { ...rules[1], column: '编号' }]);
  const restored = resumeNetworkComparison('target', { sqliteSide: 'source' }).mapping(reversed);
  expect(restored).toEqual(resumeNetworkComparison('source', { sqliteSide: 'source', renames }).mapping(pairs));
  expect(restored[0]).toEqual({ source: '编号', target: 'id', key: true });
  expect(pairs[0]).toEqual({ source: '旧名', target: '旧名', key: true });
});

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
